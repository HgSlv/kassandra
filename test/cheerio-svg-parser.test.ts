import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Diagram, planPresentation } from '../src/domain';
import { CheerioParsedDiagrams, CheerioSvgParser } from '../src/adapters';
import { serializeSvg } from '../src/adapters/parsing/svg-tree';

async function parseSvgs(svgByName: Record<string, string>): Promise<CheerioParsedDiagrams> {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kassandra-parser-'));
  try {
    const svgPaths = Object.entries(svgByName).map(([name, svg]) => {
      const svgPath = path.join(workDir, `${name}.svg`);
      fs.writeFileSync(svgPath, svg);
      return svgPath;
    });
    return await new CheerioSvgParser().parse(svgPaths);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

/**
 * Nested transforms around a node and a plain rect, plus a marker circle that must not count:
 * - node rect: translate(100, 50) scale(2) translate(10, 10) maps (-5, -5)..(5, 5) to (110, 60)..(130, 80);
 * - plain rect: translate(100, 50) matrix(1 0 0 1 50 0) maps (0, 0)..(20, 20) to (150, 50)..(170, 70).
 */
const NESTED_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">
  <defs><marker id="dot"><circle cx="5" cy="5" r="5"/></marker></defs>
  <g transform="translate(100, 50)">
    <g transform="scale(2)">
      <g class="node" transform="translate(10, 10)">
        <rect class="label-container" x="-5" y="-5" width="10" height="10"/>
        <text>child</text>
      </g>
    </g>
    <g transform="matrix(1 0 0 1 50 0)"><rect x="0" y="0" width="20" height="20"/></g>
  </g>
</svg>`;

describe('CheerioSvgParser geometry', () => {
  let diagram: Diagram;

  before(async () => {
    const parsed = await parseSvgs({ nested: NESTED_SVG });
    [diagram] = parsed.diagrams;
  });

  it('reads content bounds in the diagram coordinates, leaving out marker shapes', () => {
    assert.deepEqual(diagram.contentBounds, { x: 110, y: 50, width: 60, height: 30 });
  });

  it('places the node frame through every enclosing transform', () => {
    const [node] = diagram.nodes;
    assert.deepEqual(node.translate, { x: 120, y: 70 });
    assert.deepEqual(node.frame, { x: -10, y: -10, width: 20, height: 20 });
  });
});

/** Mermaid scopes its style to the svg's own id and derives marker ids from it; every render uses `my-svg`. */
const SCOPED_SVG = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" id="my-svg" viewBox="0 0 100 100">
  <style>#my-svg{fill:#333;}#my-svg .node rect{fill:#ECECFF;}#my-svg2 .node{fill:red;}#my-svg-arrow path{fill:blue;}</style>
  <marker id="my-svg_flowchart-v2-pointEnd"><path d="M0,0"/></marker>
  <marker id="my-svg-arrow"><path d="M0,0"/></marker>
  <g id="my-svg2"/>
  <path id="L_A_B_0" marker-start="url(#my-svg-arrow)" marker-end="url(#my-svg_flowchart-v2-pointEnd)" style="stroke:url(#my-svg_gradient)" d="M0,0"/>
  <use href="#my-svg_flowchart-v2-pointEnd" xlink:href="#my-svg_flowchart-v2-pointEnd"/>
  <use href="#my-svg2"/>
  <g class="node"><rect width="10" height="10"/><text>Client</text></g>
</svg>`;

describe('CheerioSvgParser diagram id', () => {
  let html: string;

  before(async () => {
    const parsed = await parseSvgs({ 'Auth Service': SCOPED_SVG });
    const document = parsed.documents.get('Auth Service');
    assert.ok(document, 'Auth Service was not parsed');
    html = serializeSvg(document.root);
  });

  it('renames the root id and every id derived from it to the diagram target id', () => {
    assert.match(html, /^<svg [^>]*id="diagram-auth-service"/);
    assert.ok(html.includes('id="diagram-auth-service_flowchart-v2-pointEnd"'));
    assert.ok(html.includes('marker-end="url(#diagram-auth-service_flowchart-v2-pointEnd)"'));
    assert.ok(html.includes('style="stroke:url(#diagram-auth-service_gradient)"'));
    assert.ok(
      html.includes(
        '<use href="#diagram-auth-service_flowchart-v2-pointEnd" xlink:href="#diagram-auth-service_flowchart-v2-pointEnd"/>'
      )
    );
  });

  it('keeps a hyphenated derived id apart from the target id of a diagram with the longer name', () => {
    assert.ok(html.includes('<marker id="diagram-auth-service_arrow">'));
    assert.ok(html.includes('marker-start="url(#diagram-auth-service_arrow)"'));
    assert.ok(html.includes('#diagram-auth-service_arrow path{fill:blue;}'));
  });

  it('rescopes the style selectors to the diagram target id', () => {
    assert.ok(html.includes('#diagram-auth-service{fill:#333;}#diagram-auth-service .node rect{fill:#ECECFF;}'));
  });

  it('leaves ids that only share the leading characters untouched', () => {
    assert.ok(html.includes('#my-svg2 .node{fill:red;}'));
    assert.ok(html.includes('<g id="my-svg2"/>'));
    assert.ok(html.includes('<use href="#my-svg2"/>'));
    assert.ok(!html.includes('my-svg_'));
    assert.ok(!/["#]my-svg["{ )]/.test(html));
  });
});

/** Mermaid draws a flowchart subgraph as `g.cluster` (rect plus a foreignObject title) beside the `g.node` boxes. */
const flowchartWithSubgraph = (
  subgraphTitle: string
): string => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">
  <g class="root">
    <g class="clusters">
      <g class="cluster" id="subGraph0"><rect x="10" y="10" width="300" height="200"/>
        <g class="cluster-label"><foreignObject width="80" height="24"><div><span class="nodeLabel">${subgraphTitle}</span></div></foreignObject></g>
      </g>
    </g>
    <g class="nodes">
      <g class="node default" transform="translate(100, 100)"><rect class="basic label-container" x="-30" y="-20" width="60" height="40"/><g class="label"><foreignObject width="40" height="24"><div><span class="nodeLabel">Api</span></div></foreignObject></g></g>
    </g>
  </g>
</svg>`;

describe('CheerioSvgParser flowchart subgraphs', () => {
  let diagrams: readonly Diagram[];

  before(async () => {
    const parsed = await parseSvgs({
      main: flowchartWithSubgraph('Storage layer'),
      'Storage layer':
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g class="node"><rect width="10" height="10"/><text>Disk</text></g></svg>',
      Api: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g class="node"><rect width="10" height="10"/><text>Handler</text></g></svg>'
    });
    diagrams = parsed.diagrams;
  });

  it('reads the subgraph as a node labelled with its title, after the nodes so that a node wins a shared label', () => {
    const [main] = diagrams;
    assert.deepEqual(
      main.nodes.map((node) => node.labels),
      [['Api'], ['Storage layer']]
    );
    assert.deepEqual(main.nodes[1].frame, { x: 10, y: 10, width: 300, height: 200 });
  });

  it('links a subgraph whose title names a diagram, and keeps the nodes inside it linkable', () => {
    const plan = planPresentation(diagrams, 'main');
    assert.deepEqual(
      plan.links.map(({ parentName, nodeIndex, childName, via }) => ({ parentName, nodeIndex, childName, via })),
      [
        { parentName: 'main', nodeIndex: 0, childName: 'Api', via: 'label' },
        { parentName: 'main', nodeIndex: 1, childName: 'Storage layer', via: 'label' }
      ]
    );
  });
});

/** Mermaid marks C4 boxes with `node` and their name with `c4-name`; a boundary is a bare group. */
const C4_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" aria-roledescription="c4">
  <g>
    <g class="node c4-shape c4-container" transform="translate(100, 100)">
      <rect class="basic label-container" x="-50" y="-30" width="100" height="60"/>
      <g class="label">
        <g class="c4-name"><g><rect class="background"/><text>
          <tspan class="text-outer-tspan"><tspan>Web</tspan><tspan> Store</tspan></tspan><tspan class="text-outer-tspan"><tspan>Front</tspan></tspan>
        </text></g></g>
        <g class="c4-type"><g><rect class="background"/><text><tspan class="text-outer-tspan">[Container]</tspan></text></g></g>
        <g class="c4-descr"><g><rect class="background"/><text><tspan class="text-outer-tspan">Takes orders for the</tspan><tspan class="text-outer-tspan">Payment System</tspan></text></g></g>
      </g>
    </g>
  </g>
  <g><rect x="10" y="20" width="300" height="200"/><text>Shop</text><text>[SYSTEM]</text></g>
</svg>`;

describe('CheerioSvgParser C4 diagrams', () => {
  let diagram: Diagram;

  before(async () => {
    const parsed = await parseSvgs({ context: C4_SVG });
    [diagram] = parsed.diagrams;
  });

  it('labels a box with its whole name only, so that a line of its description cannot link', () => {
    assert.deepEqual(diagram.nodes[0].labels, ['Web Store Front']);
  });

  it('reads a boundary as a node, labelled with its name only', () => {
    assert.equal(diagram.nodes.length, 2);
    assert.deepEqual(diagram.nodes[1].labels, ['Shop']);
    assert.deepEqual(diagram.nodes[1].frame, { x: 10, y: 20, width: 300, height: 200 });
  });
});

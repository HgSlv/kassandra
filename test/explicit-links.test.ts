import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BuildPresentation, DiagramEntry, DiagramRenderer, PresentationWriter, RenderResult } from '../src/application';
import { CheerioSvgParser, FsDiagramSource, FsLinkManifestSource, SvgPresentationEmitter } from '../src/infrastructure';

const SVG_NS = 'xmlns="http://www.w3.org/2000/svg"';

/** A box with a label, the shape a sequence diagram gives each participant (top and bottom). */
const participant = (label: string, x: number, y: number): string =>
  `<g><rect x="${x}" y="${y}" width="150" height="65"/><text x="${x + 75}" y="${y + 32}"><tspan>${label}</tspan></text></g>`;

const renders: Record<string, string> = {
  main: `<svg ${SVG_NS} viewBox="0 0 400 300">${participant('User', 0, 0)}${participant('Server', 200, 0)}<line x1="75" y1="65" x2="75" y2="235"/>${participant('User', 0, 235)}${participant('Server', 200, 235)}</svg>`,
  login: `<svg ${SVG_NS} viewBox="0 0 200 100">${participant('Session', 0, 0)}</svg>`
};

/** Stands in for mermaid-cli like the characterization test: returns hand-written renders. */
class HandWrittenRenders implements DiagramRenderer {
  constructor(private readonly renderedDir: string) {}

  render(entries: readonly DiagramEntry[]): Promise<RenderResult> {
    return Promise.resolve({
      svgPaths: entries.map((entry) => path.join(this.renderedDir, `${entry.name}.svg`)),
      failures: []
    });
  }
}

class CapturingWriter implements PresentationWriter {
  svg = '';

  write(_outputPath: string, svg: string): Promise<void> {
    this.svg = svg;
    return Promise.resolve();
  }
}

async function buildSet(manifest: object | undefined) {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kassandra-explicit-'));
  try {
    const inputDir = path.join(workDir, 'diagrams');
    const renderedDir = path.join(workDir, 'rendered');
    fs.mkdirSync(inputDir);
    fs.mkdirSync(renderedDir);
    for (const [name, svg] of Object.entries(renders)) {
      fs.writeFileSync(path.join(inputDir, `${name}.mmd`), 'sequenceDiagram\n');
      fs.writeFileSync(path.join(renderedDir, `${name}.svg`), svg);
    }
    if (manifest) {
      fs.writeFileSync(path.join(inputDir, 'kassandra.json'), JSON.stringify(manifest));
    }

    const writer = new CapturingWriter();
    const result = await new BuildPresentation({
      source: new FsDiagramSource(inputDir),
      linkManifest: new FsLinkManifestSource(inputDir),
      renderer: new HandWrittenRenders(renderedDir),
      parser: new CheerioSvgParser(),
      emitter: new SvgPresentationEmitter(),
      writer
    }).execute({ rootName: 'main', outputPath: 'presentation.svg' });
    return { svg: writer.svg, warnings: result.warnings };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

const anchorsTo = (svg: string, targetId: string): number => svg.split(`<a href="#${targetId}">`).length - 1;

describe('explicit links on a sequence-diagram-like set', () => {
  it('links every participant box the manifest names, and nothing warns', async () => {
    const { svg, warnings } = await buildSet({ links: [{ diagram: 'main', node: 'server', target: 'login' }] });
    assert.equal(anchorsTo(svg, 'diagram-login'), 2);
    assert.match(svg, /<a href="#diagram-login"><title>Open login diagram<\/title><g><rect x="200" y="0"/);
    assert.deepEqual(warnings, []);
  });

  it('warns when a child is linked from several distinct nodes, naming each placement', async () => {
    const { svg, warnings } = await buildSet({
      links: [
        { diagram: 'main', node: 'Server', target: 'login' },
        { diagram: 'main', node: 'User', target: 'login' }
      ]
    });
    assert.equal(anchorsTo(svg, 'diagram-login'), 4);
    assert.deepEqual(warnings, [
      'diagram "login" is linked from 2 nodes (main/User, main/Server); zooming goes to the first placement'
    ]);
  });

  it('links nothing without a manifest and warns that the child is unreachable', async () => {
    const { svg, warnings } = await buildSet(undefined);
    assert.equal(anchorsTo(svg, 'diagram-login'), 0);
    assert.deepEqual(warnings, ['diagram "login" is not linked from any node and will not be reachable']);
  });

  it('fails the build naming the manifest entry when the node does not exist', async () => {
    await assert.rejects(buildSet({ links: [{ diagram: 'main', node: 'Database', target: 'login' }] }), {
      message: 'kassandra.json links[0]: node "Database" not found in diagram "main" (nodes: User, Server)'
    });
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOverviewSource,
  createDiagram,
  Diagram,
  overviewColumns,
  overviewDiagramName,
  PresentationPlan,
  selectOverviewMembers,
  toDiagramTargetId
} from '../src/domain';
import { buildFromRenders, HandWrittenBuildOptions, labelledBox, svgOf } from './hand-written-renders';

/** A node labelled with another diagram's name links to it. */
const diagram = (name: string, ...nodeLabels: string[]): Diagram =>
  createDiagram({
    name,
    targetId: toDiagramTargetId(name),
    viewBox: { x: 0, y: 0, width: 100, height: 100 },
    contentShapes: [],
    nodes: nodeLabels.map((label) => ({
      labelTexts: [label],
      frameShape: { tag: 'rect', attributes: { x: '0', y: '0', width: '10', height: '10' } },
      foreignObject: null,
      nodeToDiagram: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
    }))
  });

describe('buildOverviewSource', () => {
  it('declares one node per name, in order, labelled with the name', () => {
    const lines = buildOverviewSource(['main', 'auth']).split('\n');
    assert.equal(lines[0], 'flowchart TD');
    assert.deepEqual(lines.slice(1, 3), ['  d0["main"]', '  d1["auth"]']);
  });

  it('lays nodes out in the chosen number of columns with invisible links a column down', () => {
    const names = Array.from({ length: 10 }, (_unused, index) => `n${index}`);
    const links = buildOverviewSource(names)
      .split('\n')
      .filter((line) => line.includes('~~~'));

    // 10 nodes: 5 columns fill the last row exactly, so node i links to node i + 5.
    assert.deepEqual(links, ['  d0 ~~~ d5', '  d1 ~~~ d6', '  d2 ~~~ d7', '  d3 ~~~ d8', '  d4 ~~~ d9']);
  });

  it('draws two diagrams side by side and no links', () => {
    assert.ok(!buildOverviewSource(['a', 'b']).includes('~~~'));
  });

  it('escapes the characters a quoted label would interpret', () => {
    const source = buildOverviewSource(['Tom & "Jerry" <v2> #1 `x`']);
    assert.ok(source.includes('  d0["Tom #amp; #quot;Jerry#quot; #lt;v2#gt; #35;1 #96;x#96;"]'));
  });
});

describe('overviewColumns', () => {
  it('is the 3:2 column count, widened by up to two to leave the fewest empty cells in the last row', () => {
    assert.equal(overviewColumns(2), 2);
    assert.equal(overviewColumns(10), 5);
    assert.equal(overviewColumns(21), 7);
    assert.equal(overviewColumns(12), 6);
    assert.equal(overviewColumns(4), 4);
  });
});

describe('overviewDiagramName', () => {
  it('is kassandra-overview when no diagram has that name', () => {
    assert.equal(overviewDiagramName(['main', 'auth']), 'kassandra-overview');
  });

  it('adds a number when a diagram has the name exactly or by normalized name', () => {
    assert.equal(overviewDiagramName(['kassandra-overview']), 'kassandra-overview-2');
    assert.equal(overviewDiagramName(['Kassandra Overview', 'kassandra-overview-2']), 'kassandra-overview-3');
  });
});

describe('selectOverviewMembers', () => {
  it('is only the root when it reaches everything', () => {
    assert.deepEqual(selectOverviewMembers([diagram('main', 'a'), diagram('a')], 'main'), ['main']);
  });

  it('adds each unreachable diagram that nothing else unreachable links to, in catalog order', () => {
    const diagrams = [diagram('main'), diagram('x'), diagram('y')];
    assert.deepEqual(selectOverviewMembers(diagrams, 'main'), ['main', 'x', 'y']);
  });

  it('does not add a diagram that only another orphan links to, whichever sorts first', () => {
    const entryFirst = [diagram('main'), diagram('a-entry', 'b-child'), diagram('b-child')];
    const childFirst = [diagram('main'), diagram('a-child'), diagram('b-entry', 'a-child')];
    assert.deepEqual(selectOverviewMembers(entryFirst, 'main'), ['main', 'a-entry']);
    assert.deepEqual(selectOverviewMembers(childFirst, 'main'), ['main', 'b-entry']);
  });

  it('adds one member of an orphan cycle, since none of them is an entry point', () => {
    const diagrams = [diagram('main'), diagram('p', 'q'), diagram('q', 'p')];
    assert.deepEqual(selectOverviewMembers(diagrams, 'main'), ['main', 'p']);
  });

  it('does not add what the root reaches through a deeper chain', () => {
    const diagrams = [diagram('main', 'a'), diagram('a', 'b'), diagram('b'), diagram('lone')];
    assert.deepEqual(selectOverviewMembers(diagrams, 'main'), ['main', 'lone']);
  });
});

/** A box labelled with another diagram's name links to it. */
const render = (...labels: string[]): string =>
  svgOf(400, 300, labels.map((label, index) => labelledBox(label, 0, index * 100)).join(''));

/** `diagrams` gives the labels of each diagram's boxes; the root is `main`. */
async function build(diagrams: Record<string, string[]>, options?: HandWrittenBuildOptions) {
  const renders = Object.fromEntries(Object.entries(diagrams).map(([name, labels]) => [name, render(...labels)]));
  const { rendered, ...built } = await buildFromRenders(renders, options);
  return { ...built, overviewCalls: rendered.slice(1) };
}

const cameraTargets = (plan: PresentationPlan): string[] => plan.cameraRules.map((rule) => rule.targetId).sort();

describe('BuildPresentation with unlinked diagrams', () => {
  it('generates no overview and keeps the root when every diagram is reachable', async () => {
    const { plan, warnings, overviewCalls } = await build({ main: ['a'], a: ['detail'] });

    assert.equal(plan.rootName, 'main');
    assert.equal(plan.title, 'main');
    assert.deepEqual(overviewCalls, []);
    assert.deepEqual(warnings, []);
  });

  it('makes a generated overview the root, giving every diagram a camera rule', async () => {
    const { plan, warnings, overviewCalls } = await build({
      main: ['a'],
      a: ['x'],
      orphan1: ['x'],
      orphan2: ['x']
    });

    assert.equal(plan.rootName, 'kassandra-overview');
    assert.equal(plan.title, 'main');
    assert.equal(overviewCalls.length, 1);
    assert.equal(overviewCalls[0].length, 1);
    assert.equal(overviewCalls[0][0].name, 'kassandra-overview');
    assert.deepEqual(
      Array.from(overviewCalls[0][0].mermaidSource?.matchAll(/\["(.*)"\]/g) ?? [], (match) => match[1]),
      ['main', 'orphan1', 'orphan2']
    );
    assert.deepEqual(cameraTargets(plan), ['a', 'main', 'orphan1', 'orphan2'].map(toDiagramTargetId).sort());
    assert.deepEqual(warnings, ['2 diagrams are not linked from "main"; they are reachable from a generated overview']);
  });

  it('keeps showing titles instead of names behind an overview', async () => {
    const { plan } = await build(
      { main: ['a-2'], 'a-2': [], orphan: [] },
      { titleByName: { main: 'My App', 'a-2': 'a' } }
    );

    assert.equal(plan.rootName, 'kassandra-overview');
    assert.equal(plan.title, 'My App');
    assert.deepEqual(
      plan.cameraRules.map((rule) => rule.title),
      ['a', 'My App', 'orphan']
    );
  });

  it('shows a card only for the entry point of orphans that link to each other', async () => {
    const { plan, overviewCalls } = await build({
      main: ['a'],
      a: [],
      'b-child': ['x'],
      'z-entry': ['b-child']
    });

    assert.deepEqual(
      Array.from(overviewCalls[0][0].mermaidSource?.matchAll(/\["(.*)"\]/g) ?? [], (match) => match[1]),
      ['main', 'z-entry']
    );
    assert.deepEqual(cameraTargets(plan), ['a', 'b-child', 'main', 'z-entry'].map(toDiagramTargetId).sort());
  });

  it('resolves names that differ only by punctuation each to itself', async () => {
    const { plan } = await build({ main: ['a'], a: [], 'foo-bar': ['x'], foo_bar: ['x'] });

    const overviewLinks = plan.links.filter((link) => link.parentName === plan.rootName);
    assert.deepEqual(
      overviewLinks.map((link) => link.childName),
      ['main', 'foo-bar', 'foo_bar']
    );
  });

  it('names the overview so that it does not collide with a diagram of that name', async () => {
    const { plan } = await build({ main: ['a'], a: [], 'kassandra-overview': ['x'] });

    assert.equal(plan.rootName, 'kassandra-overview-2');
    assert.ok(cameraTargets(plan).includes(toDiagramTargetId('kassandra-overview')));
  });

  it('still warns about a diagram whose overview label does not match its name', async () => {
    const { plan, warnings } = await build(
      { main: ['a'], a: [], zeta: ['x'] },
      { alterOverview: (svg) => svg.replace('<tspan>zeta</tspan>', '<tspan>something else</tspan>') }
    );

    assert.equal(plan.rootName, 'kassandra-overview');
    assert.deepEqual(warnings, [
      '1 diagram is not linked from "main"; it is reachable from a generated overview',
      'diagram "zeta" is not linked from any node and will not be reachable'
    ]);
  });

  it('keeps the user root and warns when the overview itself cannot be rendered', async () => {
    const { plan, warnings } = await build(
      { main: ['a'], a: [], orphan: ['x'] },
      { failing: { 'kassandra-overview': 'boom\nmore' } }
    );

    assert.equal(plan.rootName, 'main');
    assert.deepEqual(warnings, [
      'the overview of unlinked diagrams could not be rendered and was skipped: boom',
      'diagram "orphan" is not linked from any node and will not be reachable'
    ]);
  });
});

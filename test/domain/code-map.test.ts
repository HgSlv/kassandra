import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CodeGraph, mapCode } from '../../src/domain';

const graphOf = (files: string[], arrows: [string, string][] = [], barrels: string[] = []): CodeGraph => ({
  files,
  dependencies: arrows.map(([source, target]) => ({ source, target })),
  barrels: new Set(barrels)
});

const sourceOf = (graph: CodeGraph, name: string, rootName = 'root'): string | undefined =>
  mapCode(graph, rootName).diagrams.find((diagram) => diagram.name === name)?.mermaidSource;

describe('mapCode', () => {
  it('draws one diagram per folder and links each folder box to its diagram', () => {
    const { rootName, diagrams, links } = mapCode(graphOf(['main.ts', 'api/http/server.ts']), 'root');

    assert.equal(rootName, 'root');
    assert.deepEqual(
      diagrams.map(({ name }) => name),
      ['root', 'api', 'api-http']
    );
    assert.deepEqual(links, [
      { diagram: 'root', node: 'api', target: 'api' },
      { diagram: 'api', node: 'http', target: 'api-http' }
    ]);
  });

  it('draws a dependency between files as one arrow between the boxes that hold them', () => {
    const graph = graphOf(
      ['api/a.ts', 'api/b.ts', 'db/c.ts'],
      [
        ['api/a.ts', 'db/c.ts'],
        ['api/b.ts', 'db/c.ts'],
        ['api/a.ts', 'api/b.ts']
      ]
    );

    assert.equal(sourceOf(graph, 'root'), 'flowchart TD\n  n0["api"]\n  n1["db"]\n  n0 --> n1\n');
    assert.equal(sourceOf(graph, 'api'), 'flowchart TD\n  n0["a.ts"]\n  n1["b.ts"]\n  n0 --> n1\n');
  });

  it("leaves a barrel out of its own folder, but keeps the arrows to that folder's box", () => {
    const graph = graphOf(
      ['main.ts', 'api/index.ts', 'api/a.ts'],
      [
        ['main.ts', 'api/index.ts'],
        ['api/index.ts', 'api/a.ts']
      ],
      ['api/index.ts']
    );

    assert.equal(sourceOf(graph, 'root'), 'flowchart TD\n  n0["api"]\n  n1["main.ts"]\n  n1 --> n0\n');
    assert.equal(sourceOf(graph, 'api'), 'flowchart TD\n  n0["a.ts"]\n');
  });

  it('shows a barrel that is alone in its folder', () => {
    assert.equal(sourceOf(graphOf(['api/index.ts'], [], ['api/index.ts']), 'api'), 'flowchart TD\n  n0["index.ts"]\n');
  });

  it('gives folders different names when link matching would confuse them', () => {
    const { rootName, diagrams, links } = mapCode(graphOf(['gson/a.java', 'a-b/c.go', 'a/b/c.go', 'x/ab']), 'gson');
    const names = diagrams.map(({ name }) => name);

    assert.equal(rootName, 'gson');
    assert.deepEqual(names, ['gson', 'a', 'a-b-2', 'a-b-3', 'gson-2', 'x']);
    assert.deepEqual(
      links.filter((link) => link.diagram === 'gson').map(({ node, target }) => [node, target]),
      [
        ['a', 'a'],
        ['a-b', 'a-b-2'],
        ['gson', 'gson-2'],
        ['x', 'x']
      ]
    );
  });

  it('escapes names that would break a Mermaid label', () => {
    assert.equal(sourceOf(graphOf(['a"#<b>.ts']), 'root'), 'flowchart TD\n  n0["a#quot;#35;#lt;b#gt;.ts"]\n');
  });

  it('reports a folder with more than 7 boxes, and not one with exactly 7', () => {
    const filesIn = (folder: string, count: number): string[] =>
      Array.from({ length: count }, (_, index) => `${folder}/${index}.ts`);

    assert.deepEqual(mapCode(graphOf([...filesIn('full', 7), ...filesIn('crowded', 8)]), 'root').crowdedFolders, [
      { folder: 'crowded', boxCount: 8 }
    ]);
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CodeGraph, CodeMap, mapCode, MapDiagram, MAX_BOXES_PER_DRAWING } from '../../src/domain';

type ArrowPair = readonly [source: string, target: string];

/** In these tests every file has an extension, so what comes after one is a symbol. */
const isSymbol = (path: string): boolean => /\.\w+\//.test(path);

const graphOf = (paths: string[], arrows: ArrowPair[] = [], barrels: string[] = []): CodeGraph => ({
  files: paths.filter((path) => !isSymbol(path)),
  symbols: paths.filter(isSymbol),
  dependencies: arrows.map(([source, target]) => ({ source, target })),
  barrels: new Set(barrels)
});

const boxesOf = ({ mermaidSource }: MapDiagram): string[] =>
  Array.from(mermaidSource.matchAll(/^ {2}n\d+\["(.*)"\]$/gm), (match) => match[1]);

function arrowsOf(diagram: MapDiagram): string[] {
  const boxes = boxesOf(diagram);
  return Array.from(
    diagram.mermaidSource.matchAll(/^ {2}n(\d+) --> n(\d+)$/gm),
    ([, from, to]) => `${boxes[Number(from)]} -> ${boxes[Number(to)]}`
  );
}

function diagramTitled(map: CodeMap, title: string): MapDiagram {
  const found = map.diagrams.filter((diagram) => diagram.title === title);
  assert.equal(found.length, 1, `${found.length} diagrams titled "${title}"`);
  return found[0];
}

const boxesByTitle = ({ diagrams }: CodeMap): Record<string, string[]> =>
  Object.fromEntries(diagrams.map((diagram) => [diagram.title, boxesOf(diagram)]));

const assertNoneCrowded = ({ diagrams }: CodeMap): void => {
  for (const diagram of diagrams) assert.ok(boxesOf(diagram).length <= MAX_BOXES_PER_DRAWING, diagram.mermaidSource);
};

const numbered = (count: number, name: (index: number) => string): string[] =>
  Array.from({ length: count }, (_, index) => name(index));

describe('mapCode', () => {
  it('draws one diagram per folder and links each folder box to its diagram', () => {
    const map = mapCode(graphOf(['main.ts', 'api/server.ts', 'api/http/get.ts', 'api/http/put.ts']), 'root');

    assert.equal(map.rootName, 'root');
    assert.deepEqual(boxesByTitle(map), {
      root: ['api', 'main.ts'],
      api: ['http', 'server.ts'],
      http: ['get.ts', 'put.ts']
    });
    assert.deepEqual(map.links, [
      { diagram: 'root', node: 'api', target: 'api' },
      { diagram: 'api', node: 'http', target: 'http' }
    ]);
  });

  it('draws a dependency between files as one arrow between the boxes that hold them', () => {
    const map = mapCode(
      graphOf(
        ['api/a.ts', 'api/b.ts', 'db/c.ts'],
        [
          ['api/a.ts', 'db/c.ts'],
          ['api/b.ts', 'db/c.ts'],
          ['api/a.ts', 'api/b.ts']
        ]
      ),
      'root'
    );

    assert.equal(diagramTitled(map, 'root').mermaidSource, 'flowchart TD\n  n0["api"]\n  n1["db"]\n  n0 --> n1\n');
    assert.deepEqual(arrowsOf(diagramTitled(map, 'api')), ['a.ts -> b.ts']);
  });

  it("leaves a barrel out of its own folder, but keeps the arrows to that folder's box", () => {
    const map = mapCode(
      graphOf(
        ['main.ts', 'api/index.ts', 'api/a.ts'],
        [
          ['main.ts', 'api/index.ts'],
          ['api/index.ts', 'api/a.ts']
        ],
        ['api/index.ts']
      ),
      'root'
    );

    assert.deepEqual(arrowsOf(diagramTitled(map, 'root')), ['main.ts -> api']);
    assert.deepEqual(boxesOf(diagramTitled(map, 'api')), ['a.ts']);
  });

  it('shows a barrel that is alone in its folder', () => {
    const map = mapCode(graphOf(['a.ts', 'api/index.ts'], [], ['api/index.ts']), 'root');
    assert.deepEqual(boxesOf(diagramTitled(map, 'api')), ['index.ts']);
  });

  it('joins folders that hold only one folder', () => {
    const map = mapCode(
      graphOf(['pom.xml', 'src/main/java/A.java', 'src/main/java/B.java'], [['src/main/java/A.java', 'pom.xml']]),
      'root'
    );
    assert.deepEqual(boxesByTitle(map), { root: ['pom.xml', 'src/main/java'], 'src/main/java': ['A.java', 'B.java'] });
    assert.deepEqual(arrowsOf(diagramTitled(map, 'root')), ['src/main/java -> pom.xml']);
  });

  it('gives diagrams names that link matching cannot confuse with each other, a file or a function', () => {
    const { rootName, diagrams, links } = mapCode(
      graphOf(['gson/a.go', 'a-b/c.go', 'x/a_b/d.go', 'x/xy', 'xy/e', 'cart/f.go', 'z.go', 'z.go/cart()', 'z.go/y()']),
      'gson'
    );
    const names = diagrams.map(({ name }) => name);

    assert.equal(rootName, 'gson');
    assert.deepEqual(names, ['gson', 'a-b', 'cart-2', 'gson-2', 'x', 'a_b-2', 'xy-2', 'z.go']);
    assert.deepEqual(links.find(({ node }) => node === 'xy')?.target, 'xy-2');
  });

  it('escapes names that would break a Mermaid label, and keeps them out of diagram names', () => {
    const { diagrams } = mapCode(graphOf(['a"#<b>.ts', 'x:"y"/z.ts']), 'root');
    assert.match(diagrams[0].mermaidSource, /n0\["a#quot;#35;#lt;b#gt;\.ts"\]/);
    assert.equal(diagrams[1].name, 'x-y-');
  });
});

describe('mapCode on files with functions', () => {
  it('opens a file into its functions and classes, and a class into its methods', () => {
    const map = mapCode(
      graphOf(
        ['cart.ts', 'cart.ts/tax()', 'cart.ts/Cart', 'cart.ts/Cart/add()', 'cart.ts/Cart/sum()', 'main.ts'],
        [
          ['main.ts', 'cart.ts'],
          ['cart.ts/Cart/sum()', 'cart.ts/tax()'],
          ['cart.ts/Cart/add()', 'cart.ts/Cart/sum()'],
          ['cart.ts/Cart', 'cart.ts/Cart/add()']
        ]
      ),
      'root'
    );

    assert.deepEqual(boxesByTitle(map), {
      root: ['cart.ts', 'main.ts'],
      'cart.ts': ['Cart', 'tax()'],
      Cart: ['add()', 'sum()']
    });
    assert.deepEqual(arrowsOf(diagramTitled(map, 'root')), ['main.ts -> cart.ts']);
    assert.deepEqual(arrowsOf(diagramTitled(map, 'cart.ts')), ['Cart -> tax()']);
    assert.deepEqual(arrowsOf(diagramTitled(map, 'Cart')), ['add() -> sum()']);
  });

  it('opens a file with a single class straight into its methods', () => {
    const map = mapCode(
      graphOf(['Cart.java', 'Cart.java/Cart', 'Cart.java/Cart/add()', 'Cart.java/Cart/sum()']),
      'root'
    );
    assert.deepEqual(boxesByTitle(map), { root: ['Cart.java'], 'Cart.java': ['add()', 'sum()'] });
  });

  it('does not open a file or class that would show a single box', () => {
    const map = mapCode(
      graphOf(['a.ts', 'a.ts/run()', 'b.ts', 'b.ts/B', 'b.ts/B/go()', 'c.ts', 'c.ts/C', 'c.ts/C/go()', 'c.ts/D']),
      'root'
    );
    assert.deepEqual(boxesByTitle(map), { root: ['a.ts', 'b.ts', 'c.ts'], 'c.ts': ['C', 'D'] });
  });
});

describe('mapCode on a crowded folder', () => {
  it('puts files that depend on each other in one group, named after the most used', () => {
    const teams = ['cart', 'mail', 'user'].map((team) => numbered(4, (index) => `${team}${index}.ts`));
    const arrows = teams.flatMap(([core, ...rest]) => rest.map((file): ArrowPair => [file, core]));
    const map = mapCode(graphOf(teams.flat(), [...arrows, ['mail1.ts', 'cart0.ts']]), 'root');

    assert.deepEqual(boxesByTitle(map), {
      root: ['cart0 +3', 'mail0 +3', 'user0 +3'],
      'cart0 +3': teams[0],
      'mail0 +3': teams[1],
      'user0 +3': teams[2]
    });
    assert.deepEqual(arrowsOf(diagramTitled(map, 'root')), ['mail0 +3 -> cart0 +3']);
  });

  it('keeps real folders in view and puts files without ties in a group of their own', () => {
    const files = [...numbered(9, (index) => `f${index}.ts`), 'api/a.ts', 'db/b.ts'];
    const map = mapCode(graphOf(files, [['f0.ts', 'f1.ts']]), 'root');

    assert.deepEqual(boxesOf(diagramTitled(map, 'root')), ['api', 'db', 'f0.ts', 'f1.ts', '7 others']);
  });

  it('groups no more folders than it must when there are too many to keep in view', () => {
    const folders = numbered(9, (index) => `d${index}/a.ts`);
    const map = mapCode(
      graphOf(
        folders,
        folders.slice(1).map((file): ArrowPair => [file, folders[0]])
      ),
      'root'
    );
    const boxes = boxesOf(diagramTitled(map, 'root'));

    assert.equal(boxes.length, MAX_BOXES_PER_DRAWING);
    assert.deepEqual(
      boxes.filter((label) => label.includes('+')),
      ['d0 +2']
    );
  });

  it('does not pull everything into one group around a file that all others use', () => {
    const files = numbered(21, (index) => `f${index}.ts`);
    const map = mapCode(
      graphOf(
        files,
        files.slice(1).map((file): ArrowPair => [file, files[0]])
      ),
      'root'
    );
    assert.equal(boxesOf(diagramTitled(map, 'root')).length, MAX_BOXES_PER_DRAWING);
  });

  it('cuts many files without ties into ranges by name', () => {
    const map = mapCode(graphOf(numbered(16, (index) => `${String.fromCharCode(97 + index)}.ts`)), 'root');
    assert.deepEqual(boxesOf(diagramTitled(map, 'root')), ['a to f', 'g to l', 'm to p']);
  });

  it('keeps the extension where two files share the rest of their name', () => {
    const files = numbered(8, (index) => `f${index}.ts`);
    const map = mapCode(
      graphOf(
        [...files, 'f0.css'],
        files.slice(1).map((file): ArrowPair => [file, 'f0.ts'])
      ),
      'root'
    );
    assert.ok(boxesOf(map.diagrams[0]).some((label) => label.startsWith('f0.ts +')));
  });

  it('never exceeds the limit and shows every file once', () => {
    const files = numbered(150, (index) => `${index % 3 ? '' : `d${index % 40}/`}f${index}.ts`);
    const toHub = files.slice(1).map((file): ArrowPair => [file, files[1]]);
    const chain = files.slice(5).map((file, index): ArrowPair => [file, files[index]]);
    const map = mapCode(graphOf(files, [...toHub, ...chain]), 'root');

    assertNoneCrowded(map);
    const shownFiles = map.diagrams.flatMap(boxesOf).filter((label) => /^f\d+\.ts$/.test(label));
    assert.deepEqual(shownFiles.sort(), files.map((file) => file.replace(/^.*\//, '')).sort());
  });
});

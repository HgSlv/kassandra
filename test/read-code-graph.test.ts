import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readCodeGraph } from '../src/adapters';

const withFolder = async (files: Record<string, string>, run: (dir: string) => Promise<void>): Promise<void> => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kassandra-code-'));
  try {
    for (const [file, content] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), content);
    }
    await run(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
};

const withRepo = (files: Record<string, string>, run: (dir: string) => Promise<void>): Promise<void> =>
  withFolder(files, (dir) => {
    execFileSync('git', ['init', '--quiet', dir]);
    return run(dir);
  });

const arrowsOf = ({ dependencies }: Awaited<ReturnType<typeof readCodeGraph>>): string[] =>
  dependencies.map(({ source, target }) => `${source} -> ${target}`).sort();

const arrowsBetweenFiles = (graph: Awaited<ReturnType<typeof readCodeGraph>>): string[] =>
  arrowsOf(graph).filter((arrow) => !arrow.includes('()'));

describe('readCodeGraph', () => {
  it('reads the files of a subfolder, with committed out and build folders, and leaves the repository as it was', () =>
    withRepo(
      {
        '.gitignore': 'ignored.ts\n',
        '.github/workflows/ci.yml': 'on: push\n',
        'src/main.ts': "import { send } from './ports';\nsend();\n",
        'src/ports/index.ts': "export * from './out/send';\n",
        'src/ports/out/send.ts': "import { log } from '../../build/log';\nexport const send = () => log();\n",
        'src/build/log.ts': 'export const log = () => {};\n',
        'src/ignored.ts': 'export const ignored = 1;\n',
        'other.ts': "import { send } from './src/ports';\nsend();\n"
      },
      async (dir) => {
        const graph = await readCodeGraph(path.join(dir, 'src'));

        assert.deepEqual(graph.files, ['build/log.ts', 'main.ts', 'ports/index.ts', 'ports/out/send.ts']);
        assert.deepEqual([...graph.barrels], ['ports/index.ts']);
        const arrows = arrowsOf(graph);
        assert.ok(arrows.includes('main.ts -> ports/index.ts'), arrows.join(', '));
        assert.ok(arrows.includes('ports/out/send.ts -> build/log.ts'), arrows.join(', '));
        assert.deepEqual(fs.readdirSync(dir).sort(), ['.git', '.github', '.gitignore', 'other.ts', 'src']);
      }
    ));

  it('finds arrows between Go files of one package, which import nothing, and none from code to its tests', () =>
    withRepo(
      {
        'go.mod': 'module example.com/shop\n\ngo 1.22\n',
        'cart.go': `package shop
          type Store interface { Load() int }
          func Total(s Store) int { return s.Load() * price() }`,
        'price.go': 'package shop\n\nfunc price() int { return 1 }\n',
        'cart_test.go': `package shop
          import "testing"
          type fakeStore struct{}
          func (f fakeStore) Load() int { return 1 }
          func TestTotal(t *testing.T) { if Total(fakeStore{}) != 1 { t.Fail() } }`
      },
      async (dir) => {
        assert.deepEqual(arrowsBetweenFiles(await readCodeGraph(dir)), [
          'cart.go -> price.go',
          'cart_test.go -> cart.go'
        ]);
      }
    ));

  it('draws no arrow to a class that only has a method of the same name as the one called', () =>
    withRepo(
      {
        'scheduler.ts':
          'export class Scheduler {\n  constructor(private readonly build: () => void) {}\n  run() {\n    this.build();\n  }\n}\n',
        'use-case.ts':
          "import { ItemSource } from './ports';\ninterface Deps {\n  readonly source: ItemSource;\n}\nexport class UseCase {\n  constructor(private readonly deps: Deps) {}\n  run() {\n    const { source } = this.deps;\n    return source.listItems();\n  }\n}\n",
        'ports/index.ts': "export * from './source';\n",
        'ports/source.ts': 'export interface ItemSource {\n  listItems(): string[];\n}\n',
        'adapter.ts': 'export class FsItemSource {\n  listItems() {\n    return [];\n  }\n}\n',
        'live.ts': 'export class Live {\n  build() {\n    return 1;\n  }\n}\n'
      },
      async (dir) => {
        assert.deepEqual(arrowsBetweenFiles(await readCodeGraph(dir)), [
          'ports/index.ts -> ports/source.ts',
          'use-case.ts -> ports/index.ts',
          'use-case.ts -> ports/source.ts'
        ]);
      }
    ));

  it('reads the functions and classes in a file and which of them use each other', () =>
    withRepo(
      {
        'cart.ts': `
          export const LIMIT = 3;
          export type Id = string;
          export function map(x: number) { return x; }
          export const total = (items: number[]) => {
            const add = () => 1;
            return items.map((i) => i + add());
          };
          export class Cart {
            add() { return this.check(); }
            check() { return map(2); }
          }`
      },
      async (dir) => {
        const graph = await readCodeGraph(dir);
        assert.deepEqual([...graph.symbols].sort(), [
          'cart.ts/Cart',
          'cart.ts/Cart/add()',
          'cart.ts/Cart/check()',
          'cart.ts/map()',
          'cart.ts/total()'
        ]);
        assert.deepEqual(arrowsOf(graph), [
          'cart.ts/Cart/add() -> cart.ts/Cart/check()',
          'cart.ts/Cart/check() -> cart.ts/map()'
        ]);
      }
    ));

  it('sees through a Java package, counts overloads once and leaves nameless classes to their function', () =>
    withRepo(
      {
        'Shop.java': `
          package shop;
          public class Shop {
            interface Clock { long now(); }
            Clock clock = new Clock() { public long now() { return 1; } };
            void sell() { sell(1); }
            void sell(int n) { new Runnable() { public void run() { pay(); } }.run(); }
            void pay() {}
          }`
      },
      async (dir) => {
        const graph = await readCodeGraph(dir);
        assert.deepEqual([...graph.symbols].sort(), [
          'Shop.java/Shop',
          'Shop.java/Shop/Clock',
          'Shop.java/Shop/Clock/now()',
          'Shop.java/Shop/pay()',
          'Shop.java/Shop/sell()'
        ]);
        assert.ok(arrowsOf(graph).includes('Shop.java/Shop/sell() -> Shop.java/Shop/pay()'));
      }
    ));

  it('keeps a slash in a name from splitting its path', () =>
    withRepo(
      { 'v.cpp': 'struct V { V operator/(int n) { return *this; } V half() { return *this; } };\n' },
      async (dir) => {
        assert.deepEqual([...(await readCodeGraph(dir)).symbols].sort(), [
          'v.cpp/V',
          'v.cpp/V/half()',
          'v.cpp/V/operator∕()'
        ]);
      }
    ));

  it('does not follow a link out of the repository', () =>
    withFolder({ 'secret.ts': 'export const secret = 1;\n' }, (outside) =>
      withRepo({ 'main.ts': 'export const main = 1;\n' }, async (dir) => {
        fs.symlinkSync(path.join(outside, 'secret.ts'), path.join(dir, 'link.ts'));
        assert.deepEqual((await readCodeGraph(dir)).files, ['main.ts']);
      })
    ));

  it('explains a folder that is not in a git repository', () =>
    withFolder({ 'main.ts': 'export const main = 1;\n' }, async (dir) => {
      await assert.rejects(readCodeGraph(dir), /must be a folder in a git repository/);
    }));

  it('explains a folder without code', () =>
    withRepo({ 'notes.txt': 'nothing to draw\n' }, async (dir) => {
      await assert.rejects(readCodeGraph(dir), /No source files that CodeGraph can read/);
    }));
});

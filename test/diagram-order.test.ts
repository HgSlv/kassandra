import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { FsDiagramSource, orderDiagramNames } from '../src/infrastructure';

const repoRoot = path.resolve(process.cwd());
const diagramSets = JSON.parse(fs.readFileSync(path.join(repoRoot, 'test', 'fixtures', 'sets.json'), 'utf8')) as Record<
  string,
  { order: string[] }
>;
const sourceDirs: Record<string, string> = {
  'test-diagrams': path.join(repoRoot, 'test-diagrams'),
  'kassandra-c4': path.join(repoRoot, '.kassandra-c4')
};

describe('diagram order', () => {
  it('sorts names by UTF-16 code units, so capitalized names come first', () => {
    assert.deepEqual(orderDiagramNames(['component', 'Example System', 'system-context']), [
      'Example System',
      'component',
      'system-context'
    ]);
  });

  for (const [setName, diagramSet] of Object.entries(diagramSets)) {
    it(`lists ${setName} in the fixture order`, async () => {
      const entries = await new FsDiagramSource(sourceDirs[setName]).listDiagrams();
      assert.deepEqual(
        entries.map((entry) => entry.name),
        diagramSet.order
      );
      assert.deepEqual(
        entries.map((entry) => entry.path),
        diagramSet.order.map((name) => path.join(sourceDirs[setName], `${name}.mmd`))
      );
    });
  }

  it('starts the C4 set with "Example System"', async () => {
    const entries = await new FsDiagramSource(sourceDirs['kassandra-c4']).listDiagrams();
    assert.equal(entries[0].name, 'Example System');
  });
});

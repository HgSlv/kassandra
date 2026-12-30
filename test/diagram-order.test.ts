import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { FsDiagramSource } from '../src/infrastructure';
import { fixtureSets } from './fixture-sets';

describe('diagram order', () => {
  for (const [setName, { sourceDir, order }] of Object.entries(fixtureSets)) {
    it(`lists ${setName} in the fixture order`, async () => {
      const entries = await new FsDiagramSource(sourceDir).listDiagrams();
      assert.deepEqual(
        entries.map((entry) => entry.name),
        order
      );
      assert.deepEqual(
        entries.map((entry) => entry.path),
        order.map((name) => path.join(sourceDir, `${name}.mmd`))
      );
    });
  }
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseDiagrams, compileFractalSvg } from '../src/utils/compiler';

interface DiagramSet {
  root: string;
  order: string[];
}

const repoRoot = path.resolve(process.cwd());
const fixturesDir = path.join(repoRoot, 'test', 'fixtures');
const diagramSets: Record<string, DiagramSet> = JSON.parse(
  fs.readFileSync(path.join(fixturesDir, 'sets.json'), 'utf8')
);

describe('fractal svg compiler characterization', () => {
  for (const [setName, diagramSet] of Object.entries(diagramSets)) {
    it(`compiles ${setName} identically to the committed oracle`, async () => {
      const svgPaths = diagramSet.order.map((diagramName) =>
        path.join(fixturesDir, 'rendered', setName, `${diagramName}.svg`)
      );
      const expectedSvg = fs.readFileSync(path.join(fixturesDir, 'expected', `${setName}.svg`), 'utf8');

      const diagrams = await parseDiagrams(svgPaths);
      const result = compileFractalSvg(diagrams, diagramSet.root);

      assert.equal(result.svg, expectedSvg);
    });
  }
});

import fs from 'node:fs';
import path from 'node:path';
import { RecordedBuild, recordBuild } from './record-build';
import { repoRoot } from './repo';

/** A diagram folder of the repository whose Mermaid renders, and the presentation built from them, are committed. */
export interface FixtureSet {
  readonly root: string;
  /** Names of the diagrams, in presentation order. */
  readonly order: readonly string[];
  readonly sourceDir: string;
  /** The committed presentation the set must build to, byte for byte. */
  readonly expectedPath: string;
}

const fixturesDir = path.join(repoRoot, 'test', 'fixtures');
const sourceDirs: Record<string, string> = {
  'test-diagrams': path.join(repoRoot, 'test-diagrams'),
  'c4-banking': path.join(repoRoot, 'test-diagrams-c4')
};

const listedSets = JSON.parse(fs.readFileSync(path.join(fixturesDir, 'sets.json'), 'utf8')) as Record<
  string,
  Pick<FixtureSet, 'root' | 'order'>
>;

export const fixtureSets: Record<string, FixtureSet> = Object.fromEntries(
  Object.entries(listedSets).map(([setName, listed]) => [
    setName,
    {
      ...listed,
      sourceDir: sourceDirs[setName],
      expectedPath: path.join(fixturesDir, 'expected', `${setName}.svg`)
    }
  ])
);

/** Builds a fixture set from its committed renders, which stand in for mermaid-cli. */
export function buildFixtureSet(setName: string): Promise<RecordedBuild> {
  const { sourceDir, root } = fixtureSets[setName];
  return recordBuild(sourceDir, root, {
    render: (entries) =>
      Promise.resolve({
        svgPaths: entries.map((entry) => path.join(fixturesDir, 'rendered', setName, `${entry.name}.svg`)),
        failures: []
      })
  });
}

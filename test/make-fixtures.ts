/** Rewrites the expected presentation of every fixture set after an intended change to the output: `npm run fixtures`. */
import fs from 'node:fs';
import { buildFixtureSet, fixtureSets } from './fixture-sets';

async function main(): Promise<void> {
  for (const [setName, { expectedPath }] of Object.entries(fixtureSets)) {
    fs.writeFileSync(expectedPath, (await buildFixtureSet(setName)).svg);
  }
}

void main();

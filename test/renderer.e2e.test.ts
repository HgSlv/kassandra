import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MermaidSession } from '../src/infrastructure';
import { repoPuppeteerConfig, skipE2e } from './repo';

describe('MermaidSession end to end (real headless Chrome)', () => {
  it('reports a source mermaid cannot parse as a failure and renders the others', { skip: skipE2e }, async () => {
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kassandra-e2e-'));
    const session = await MermaidSession.open(path.join(workDir, 'out'), {
      puppeteerConfig: await repoPuppeteerConfig()
    });
    try {
      const entries = [
        ['a-valid', 'graph TD; A-->B'],
        ['broken', 'this is not a mermaid diagram'],
        ['z-valid', 'graph TD; C-->D']
      ].map(([name, text]) => {
        const entryPath = path.join(workDir, `${name}.mmd`);
        fs.writeFileSync(entryPath, text);
        return { name, path: entryPath };
      });

      const { svgPaths, failures } = await session.render(entries);

      assert.deepEqual(
        svgPaths,
        ['a-valid', 'z-valid'].map((name) => path.join(workDir, 'out', `${name}.svg`))
      );
      assert.deepEqual(
        failures.map((failure) => failure.name),
        ['broken']
      );
      assert.ok(failures[0].message.length > 0);
    } finally {
      await session.close();
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  });
});

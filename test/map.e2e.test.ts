import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mapCode } from '../src/domain';
import { buildSvg } from '../src/entrypoints/build-svg';
import { repoRoot, skipE2e } from './repo';

describe('a code map end to end (real headless Chrome)', () => {
  it('links every folder and file that opens, and shows every name as written', { skip: skipE2e }, async () => {
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kassandra-map-e2e-'));
    try {
      const outputPath = path.join(workDir, 'map.svg');
      const files = [
        '__init__.py',
        '__tests__/a.ts',
        'a-b/c.go',
        'a_b/d.go',
        '[id]/page.tsx',
        '1. notes/*x*.ts',
        'src/main/java/A.java'
      ];
      const { diagrams, links, rootName } = mapCode(
        { files, symbols: ['__init__.py/__call__()', '__init__.py/operator<()'], dependencies: [], barrels: new Set() },
        'app'
      );
      const warnings: string[] = [];

      await buildSvg({
        source: { listDiagrams: () => Promise.resolve([...diagrams]) },
        linkManifest: { load: () => Promise.resolve({ links }) },
        rootName,
        outputPath,
        puppeteerConfigPath: path.join(repoRoot, 'puppeteer-config.json'),
        log: () => {},
        logWarning: (warning) => warnings.push(warning)
      });

      assert.deepEqual(warnings, []);
      const svg = fs.readFileSync(outputPath, 'utf-8');
      for (const name of [...files.slice(0, -1).flatMap((file) => file.split('/')), 'src/main/java', 'A.java']) {
        assert.ok(svg.includes(`>${name}<`), `${name} is not shown as written`);
      }
      assert.ok(svg.includes('>__call__()<'));
      assert.ok(svg.includes('>operator&lt;()<'));
      for (const title of ['src/main/java', '__init__.py']) {
        assert.ok(svg.includes(`<title>Open ${title} diagram</title>`), `${title} does not open`);
      }
    } finally {
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { LaunchOptions } from 'puppeteer';
import { FsDiagramSource, MermaidRenderer } from '../src/infrastructure';

const repoRoot = path.resolve(process.cwd());
const runE2e = process.env.KASSANDRA_E2E === '1';

describe('MermaidRenderer end to end (real headless Chrome)', () => {
  it(
    'renders every test-diagrams source to a non-empty svg',
    { skip: !runE2e && 'set KASSANDRA_E2E=1 to run' },
    async () => {
      const puppeteerConfig = JSON.parse(
        fs.readFileSync(path.join(repoRoot, 'puppeteer-config.json'), 'utf8')
      ) as LaunchOptions;
      const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kassandra-e2e-'));
      try {
        const entries = await new FsDiagramSource(path.join(repoRoot, 'test-diagrams')).listDiagrams();
        const svgPaths = await new MermaidRenderer(outputDir, { puppeteerConfig }).render(entries);

        assert.deepEqual(
          svgPaths,
          entries.map((entry) => path.join(outputDir, `${entry.name}.svg`))
        );
        assert.equal(svgPaths.length, 2);
        for (const svgPath of svgPaths) {
          const svg = fs.readFileSync(svgPath, 'utf8');
          assert.ok(svg.length > 0, `${svgPath} is empty`);
          assert.ok(svg.includes('<svg'), `${svgPath} has no <svg`);
        }
      } finally {
        fs.rmSync(outputDir, { recursive: true, force: true });
      }
    }
  );
});

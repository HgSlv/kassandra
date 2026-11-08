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
        const { svgPaths, failures } = await new MermaidRenderer(outputDir, { puppeteerConfig }).render(entries);
        assert.deepEqual(failures, []);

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

  it(
    'reports a source mermaid cannot parse as a failure and renders the others',
    { skip: !runE2e && 'set KASSANDRA_E2E=1 to run' },
    async () => {
      const puppeteerConfig = JSON.parse(
        fs.readFileSync(path.join(repoRoot, 'puppeteer-config.json'), 'utf8')
      ) as LaunchOptions;
      const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kassandra-e2e-'));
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

        const { svgPaths, failures } = await new MermaidRenderer(path.join(workDir, 'out'), {
          puppeteerConfig
        }).render(entries);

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
        fs.rmSync(workDir, { recursive: true, force: true });
      }
    }
  );
});

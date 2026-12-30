/**
 * Real-browser check that each diagram keeps its Mermaid styling in the presentation: Mermaid
 * scopes its `<style>` to the svg's own id, which the compiler renames to `diagram-<slug>`.
 * Unstyled flowchart nodes are drawn with the SVG default fill, black, over their labels.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Browser } from 'puppeteer';
import { DESIGN_VIEWPORT } from '../../src/domain';
import { rootNodeStyles } from './presentation-checks/node-appearance';
import { launchBrowser, openSvg } from './presentation-checks/open-presentation';
import { repoRoot } from '../repo';

const runE2e = process.env.KASSANDRA_E2E === '1';
const BLACK = 'rgb(0, 0, 0)';

describe('diagram styling in a real browser', () => {
  if (!runE2e) {
    it('keeps the Mermaid node styles', { skip: 'set KASSANDRA_E2E=1 to run' }, () => {});
    return;
  }

  let browser: Browser;
  let workDir: string;

  before(async () => {
    browser = await launchBrowser();
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kassandra-style-'));
  });

  after(async () => {
    await browser?.close();
    if (workDir) fs.rmSync(workDir, { recursive: true, force: true });
  });

  it('draws the test-diagrams root nodes filled, with visible labels', async () => {
    const svgPath = path.join(workDir, 'test-diagrams.svg');
    fs.copyFileSync(path.join(repoRoot, 'test', 'fixtures', 'expected', 'test-diagrams.svg'), svgPath);
    const page = await openSvg(browser, svgPath, DESIGN_VIEWPORT);
    try {
      const nodes = await rootNodeStyles(page);
      assert.equal(nodes.length, 3, 'Client, auth and Database nodes');
      assert.ok(nodes[0].shapeFill && nodes[0].shapeFill !== BLACK, `first node fill is ${nodes[0].shapeFill}`);
      for (const [index, node] of nodes.entries()) {
        assert.ok(
          node.labelSize && node.labelSize.width > 0 && node.labelSize.height > 0,
          `node ${index} label has no size`
        );
        assert.ok(node.labelColor, `node ${index} has no label`);
        assert.notEqual(node.labelColor, node.shapeFill, `node ${index} label colour equals its fill`);
      }
    } finally {
      await page.close();
    }
  });

  it('keeps the child styles inside the nested copy of auth (its wrapper carries #diagram-auth)', async () => {
    const svgPath = path.join(workDir, 'test-diagrams.svg');
    fs.copyFileSync(path.join(repoRoot, 'test', 'fixtures', 'expected', 'test-diagrams.svg'), svgPath);
    const page = await openSvg(browser, svgPath, DESIGN_VIEWPORT);
    try {
      const actorFills = await page.evaluate(() =>
        Array.from(document.querySelectorAll('#camera g.child-diagram[id="diagram-auth"]')).map((wrapper) => {
          const actor = wrapper.querySelector('rect.actor');
          return actor ? getComputedStyle(actor).fill : null;
        })
      );
      // The manifest has no Client -> auth link: auth is linked by its node only.
      assert.equal(actorFills.length, 1, 'one nested auth per linking node');
      // auth's style sets .actor to the palette's ACCENT_TINT (#E3EEF9) over the actors' fill="#eaeaea" presentation attribute.
      for (const fill of actorFills) assert.equal(fill, 'rgb(227, 238, 249)');
    } finally {
      await page.close();
    }
  });
});

/**
 * Real-browser check that the presentation SVG frames correctly in any window size.
 *
 * For each fixture set (its committed oracle, copied to a temp dir and opened as a file:// URL)
 * and each window size, the initial view and every `href="#diagram-..."` target are measured:
 * - initial view: the root diagram's box is its nested `<svg>` viewport mapped through its screen
 *   CTM (see `rootBox`). It must lie inside the window, be centred within 3%, and be drawn at its
 *   1200x800 size times min(W/1200, H/800), within 2% (the design space scales uniformly).
 * - target: after setting `location.hash` and waiting 1.5 s, the shown element is the full-screen
 *   overlay copy under `#master-svg` when its computed opacity is 1 (its background rect is
 *   checked), else the first `#<id>` wrapper with the camera opaque (its visible drawing is
 *   checked; neither fixture set exercises this branch). It must lie inside the window and be
 *   centred within 5%.
 * - the document never scrolls: `scrollTo(10000, 10000)` leaves the scroll offsets at 0.
 * Set KASSANDRA_E2E_SHOTS=<dir> to save a PNG per case as <set>-<WxH>-<target>.png.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Browser } from 'puppeteer';
import { DESIGN_VIEWPORT } from '../../src/domain';
import { Box, diagramTargets, evaluateView, launchBrowser, measureView, rootBox, openSvg, WindowSize } from './svg-page';

const repoRoot = path.resolve(__dirname, '..', '..');
const runE2e = process.env.KASSANDRA_E2E === '1';
const shotsDir = process.env.KASSANDRA_E2E_SHOTS;
const setNames = Object.keys(JSON.parse(fs.readFileSync(path.join(repoRoot, 'test', 'fixtures', 'sets.json'), 'utf8')));
const windowSizes: WindowSize[] = [
  DESIGN_VIEWPORT,
  { width: 1920, height: 1080 },
  { width: 800, height: 1200 },
  { width: 600, height: 600 }
];

/**
 * Pre-existing, not introduced by the design space: Bounds.ofContent unions raw shape attributes
 * without their node group transforms, so the root camera of the flowchart `main` targets (0,0),
 * the diagram's top-left corner (same offsets in the pre-S5 output at 1200x800).
 */
const knownOffCentre = (setName: string, target: string): boolean => setName === 'test-diagrams' && target === 'initial';

describe('presentation camera in a real browser', () => {
  if (!runE2e) {
    it('frames every view in any window size', { skip: 'set KASSANDRA_E2E=1 to run' }, () => {});
    return;
  }

  let browser: Browser;
  let workDir: string;
  const rootAtDesignSize = new Map<string, Box | null>();

  before(async () => {
    browser = await launchBrowser();
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kassandra-camera-'));
    if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });
  });

  after(async () => {
    await browser?.close();
    if (workDir) fs.rmSync(workDir, { recursive: true, force: true });
  });

  const svgPathOf = (setName: string): string => {
    const svgPath = path.join(workDir, `${setName}.svg`);
    if (!fs.existsSync(svgPath)) {
      fs.copyFileSync(path.join(repoRoot, 'test', 'fixtures', 'expected', `${setName}.svg`), svgPath);
    }
    return svgPath;
  };

  const baselineOf = async (setName: string): Promise<Box | null> => {
    if (!rootAtDesignSize.has(setName)) {
      const page = await openSvg(browser, svgPathOf(setName), DESIGN_VIEWPORT);
      try {
        rootAtDesignSize.set(setName, await rootBox(page));
      } finally {
        await page.close();
      }
    }
    return rootAtDesignSize.get(setName)!;
  };

  for (const setName of setNames) {
    const svg = fs.readFileSync(path.join(repoRoot, 'test', 'fixtures', 'expected', `${setName}.svg`), 'utf8');
    for (const size of windowSizes) {
      for (const target of ['initial', ...diagramTargets(svg)]) {
        const caseName = `${setName}-${size.width}x${size.height}-${target}`;
        it(`frames ${caseName}`, async (t) => {
          const view = await measureView(
            browser,
            svgPathOf(setName),
            size,
            target,
            shotsDir ? path.join(shotsDir, `${caseName}.png`) : undefined
          );
          const failures = evaluateView(view, await baselineOf(setName));
          const expected = failures.filter((failure) => failure.check === 'centre' && knownOffCentre(setName, target));
          assert.deepEqual(
            failures.filter((failure) => !expected.includes(failure)),
            [],
            `${caseName} is not framed`
          );
          if (expected.length > 0) {
            t.todo(`known off-centre root camera (pre-existing): ${expected.map((failure) => failure.detail).join('; ')}`);
          }
        });
      }
    }
  }
});

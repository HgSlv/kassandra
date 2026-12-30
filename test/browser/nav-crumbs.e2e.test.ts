/**
 * Real-browser check of the breadcrumb pill's tap targets on a phone-sized window (390x844): every
 * link crumb has a transparent hit area of at least 44x44 px, the hit areas overlap neither each
 * other nor the back button's, and a tap on a crumb's text reaches that crumb's link.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Browser } from 'puppeteer';
import { BuildPresentation, PresentationWriter } from '../../src/application';
import {
  CheerioSvgParser,
  FsDiagramSource,
  FsLinkManifestSource,
  MermaidSession,
  SvgPresentationEmitter
} from '../../src/infrastructure';
import { CAMERA_SETTLE_MS } from './presentation-checks/camera-framing';
import { launchBrowser, openSvg } from './presentation-checks/open-presentation';
import { repoRoot, repoPuppeteerConfig } from '../repo';

const runE2e = process.env.KASSANDRA_E2E === '1';
const PHONE = { width: 390, height: 844 };
const MIN_TAP_PX = 44;

/** A chain deep and wordy enough that its leading crumbs collapse into "…" in the narrow pill. */
const deepSources: Record<string, string> = {
  root: 'graph TD\n    A[Start] --> B[Customer relationship management]\n    B --> C[End]',
  'Customer relationship management': 'graph TD\n    A[In] --> B[Order fulfilment pipeline]\n    B --> C[Out]',
  'Order fulfilment pipeline': 'graph TD\n    A[In] --> B[Warehouse stock adapter]\n    B --> C[Out]',
  'Warehouse stock adapter': 'graph TD\n    A[In] --> B[Inventory reconciliation worker]\n    B --> C[Out]',
  'Inventory reconciliation worker': 'graph TD\n    A[In] --> B[Nightly batch synchronisation job]\n    B --> C[Out]',
  'Nightly batch synchronisation job': 'graph TD\n    A[Read] --> B[Write]\n    B --> C[Done]'
};

class CapturingWriter implements PresentationWriter {
  svg = '';

  write(_outputPath: string, svg: string): Promise<void> {
    this.svg = svg;
    return Promise.resolve();
  }
}

interface TapReport {
  labels: string[];
  hits: Array<{ width: number; height: number; box: number[]; glyphReachesLink: boolean }>;
  back: number[];
}

describe('breadcrumb tap targets in a real browser', () => {
  if (!runE2e) {
    it('gives every crumb a 44px tap target', { skip: 'set KASSANDRA_E2E=1 to run' }, () => {});
    return;
  }

  let browser: Browser;
  let workDir: string;
  let deepSvgPath: string;

  before(async () => {
    browser = await launchBrowser();
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kassandra-crumbs-'));
    const sourceDir = path.join(workDir, 'deep');
    fs.mkdirSync(sourceDir);
    fs.writeFileSync(path.join(sourceDir, 'kassandra.json'), '{ "links": [] }');
    for (const [name, source] of Object.entries(deepSources)) {
      fs.writeFileSync(path.join(sourceDir, `${name}.mmd`), source);
    }
    const puppeteerConfig = await repoPuppeteerConfig();
    const session = await MermaidSession.open(path.join(workDir, 'deep-rendered'), { puppeteerConfig });
    const writer = new CapturingWriter();
    try {
      await new BuildPresentation({
        source: new FsDiagramSource(sourceDir),
        linkManifest: new FsLinkManifestSource(sourceDir),
        renderer: session,
        parser: new CheerioSvgParser(),
        emitter: new SvgPresentationEmitter(),
        writer
      }).execute({ rootName: 'root', outputPath: 'deep.svg' });
    } finally {
      await session.close();
    }
    deepSvgPath = path.join(workDir, 'deep.svg');
    fs.writeFileSync(deepSvgPath, writer.svg);
  });

  after(async () => {
    await browser?.close();
    if (workDir) fs.rmSync(workDir, { recursive: true, force: true });
  });

  async function tapReport(svgPath: string, hash: string): Promise<TapReport> {
    const page = await openSvg(browser, svgPath, PHONE);
    try {
      await page.evaluate((target) => {
        location.hash = target;
      }, hash);
      await new Promise((resolve) => setTimeout(resolve, CAMERA_SETTLE_MS));
      return await page.evaluate(() => {
        const isShown = (element: Element): boolean => {
          for (let ancestor: Element | null = element; ancestor; ancestor = ancestor.parentElement) {
            const style = getComputedStyle(ancestor);
            if (style.display === 'none' || style.visibility !== 'visible') return false;
          }
          return true;
        };
        const box = (rect: DOMRect): number[] => [rect.left, rect.top, rect.right, rect.bottom];
        const pill = Array.from(document.querySelectorAll('.nav-title')).find(isShown);
        if (!pill) throw new Error('no pill is shown');
        const hits = Array.from(pill.querySelectorAll('.crumb-hit')).map((hit) => {
          const link = hit.closest('a');
          const glyphs = link?.querySelector('tspan')?.getBoundingClientRect();
          const reached = glyphs
            ? document.elementFromPoint(glyphs.x + glyphs.width / 2, glyphs.y + glyphs.height / 2)
            : null;
          const rect = hit.getBoundingClientRect();
          return {
            width: rect.width,
            height: rect.height,
            box: box(rect),
            glyphReachesLink: reached?.closest('a') === link
          };
        });
        const back = document.querySelector('#master-svg > a[href="#"] rect');
        if (!back) throw new Error('no back link');
        return {
          labels: Array.from(pill.querySelectorAll('text')).map((text) => text.textContent ?? ''),
          hits,
          back: box(back.getBoundingClientRect())
        };
      });
    } finally {
      await page.close();
    }
  }

  const overlap = (a: number[], b: number[]): boolean =>
    a[0] < b[2] - 0.01 && b[0] < a[2] - 0.01 && a[1] < b[3] - 0.01 && b[1] < a[3] - 0.01;

  const cases = [
    { name: 'c4-banking #diagram-component', hash: 'diagram-component', collapsed: false },
    { name: 'a deep trail collapsed to "…"', hash: 'diagram-nightly-batch-synchronisation-job', collapsed: true }
  ];
  for (const { name, hash, collapsed } of cases) {
    it(`gives every crumb of ${name} a 44px tap target`, async () => {
      const svgPath = collapsed ? deepSvgPath : path.join(repoRoot, 'test', 'fixtures', 'expected', 'c4-banking.svg');
      const report = await tapReport(svgPath, hash);
      assert.ok(report.hits.length > 0, 'the pill has link crumbs');
      if (collapsed) assert.ok(report.labels.includes('…'), `leading crumbs collapse: ${report.labels.join(' | ')}`);
      report.hits.forEach((hit, index) => {
        assert.ok(hit.width >= MIN_TAP_PX, `crumb ${index} is ${hit.width}px wide`);
        assert.ok(hit.height >= MIN_TAP_PX, `crumb ${index} is ${hit.height}px high`);
        assert.ok(hit.glyphReachesLink, `a tap on crumb ${index}'s text reaches its link`);
        assert.ok(!overlap(hit.box, report.back), `crumb ${index} overlaps the back link`);
        report.hits.slice(index + 1).forEach((other, offset) => {
          assert.ok(!overlap(hit.box, other.box), `crumb ${index} overlaps crumb ${index + 1 + offset}`);
        });
      });
    });
  }

  for (const size of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 }
  ]) {
    it(`centres each separator between its crumbs and draws crumbs at their computed width at ${size.width}x${size.height}`, async () => {
      const page = await openSvg(browser, deepSvgPath, size);
      try {
        await page.evaluate(() => {
          location.hash = 'diagram-nightly-batch-synchronisation-job';
        });
        await page.waitForFunction(
          () =>
            Array.from(document.querySelectorAll('.nav-title')).some((group) => {
              const style = getComputedStyle(group);
              return style.visibility === 'visible' && style.opacity === '1';
            }),
          { timeout: 10 * CAMERA_SETTLE_MS }
        );
        const { gaps, widthErrors } = await page.evaluate(() => {
          const pill = Array.from(document.querySelectorAll('.nav-title')).find((group) => {
            const style = getComputedStyle(group);
            return style.visibility === 'visible' && style.opacity === '1';
          });
          if (!pill) throw new Error('no pill is shown');
          const texts = Array.from(pill.querySelectorAll('text')).sort((a, b) => a.getBBox().x - b.getBBox().x);
          const crumbs = texts.filter((text) => !text.classList.contains('crumb-separator'));
          const widthErrors = crumbs.map((crumb) =>
            Math.abs(crumb.getBBox().width - Number(crumb.getAttribute('textLength')))
          );
          const gaps = texts.flatMap((text, index) => {
            if (!text.classList.contains('crumb-separator')) return [];
            const [before, slash, after] = [texts[index - 1].getBBox(), text.getBBox(), texts[index + 1].getBBox()];
            return [{ before: slash.x - (before.x + before.width), after: after.x - (slash.x + slash.width) }];
          });
          return { gaps, widthErrors };
        });
        assert.equal(gaps.length, 2, 'the trail has two separators');
        gaps.forEach(({ before, after }, index) => {
          assert.ok(Math.abs(before - after) <= 1.5, `separator ${index}: ${before} before, ${after} after`);
        });
        widthErrors.forEach((error, index) => {
          assert.ok(error <= 1, `crumb ${index} is ${error} units off its textLength`);
        });
      } finally {
        await page.close();
      }
    });
  }
});

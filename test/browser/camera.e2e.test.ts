/**
 * Real-browser check of the CSS camera and of the nested children, hidden until clicked: each
 * fixture set and a three-level chain, in several window sizes. The criteria are documented on the
 * checks in presentation-checks/.
 * Set KASSANDRA_E2E_SHOTS=<dir> to save a PNG per case as <set>-<WxH>-<target>.png.
 */
import { after, before, describe, it } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Browser, Page } from 'puppeteer';
import { DESIGN_VIEWPORT } from '../../src/domain';
import { buildFixtureSet, fixtureSets } from '../fixture-sets';
import { RecordedBuild } from '../record-build';
import {
  CAMERA_SETTLE_MS,
  cameraOpacity,
  describeTargetView,
  evaluateCutOff,
  evaluateRootView,
  evaluateTargetSurroundings,
  evaluateTargetView,
  framedBoundsOf,
  isScrollLocked,
  targetNodes
} from './presentation-checks/camera-framing';
import { evaluateNesting, linkNodeFrames, nestedChildren } from './presentation-checks/child-nesting';
import {
  clickAndSample,
  evaluatePointerProbes,
  evaluateReveal,
  evaluateWrapperVisibility,
  linkNodeCentre,
  pointerProbes,
  resetButtonCentre,
  sampleAt
} from './presentation-checks/child-visibility';
import { Failure } from './presentation-checks/failure';
import {
  MAX_HOVER_OUTLINE_PX,
  evaluateLinkLabels,
  evaluateNodeFill,
  hoverOutlines,
  linkLabels,
  screenshotPng
} from './presentation-checks/node-appearance';
import {
  ROOT_VIEW,
  buildFromSources,
  diagramTargets,
  launchBrowser,
  openSvg
} from './presentation-checks/open-presentation';
import { Box, WindowSize, overhang, rootBox, screenBoxIn } from './presentation-checks/screen-box';
import { skipE2e } from '../repo';

const shotsDir = process.env.KASSANDRA_E2E_SHOTS;
const PORTRAIT: WindowSize = { width: 800, height: 1200 };
/** The click-through tests frame every target in these windows, so only the others open targets by direct link. */
const clickThroughSizes: WindowSize[] = [DESIGN_VIEWPORT, PORTRAIT];
const directLinkSizes: WindowSize[] = [
  { width: 1920, height: 1080 },
  { width: 600, height: 600 }
];

/** Without a portrait camera this set's tall root draws its nodes too small to sample their colour. */
const rootTooSmallToSample = { name: 'c4-banking', size: PORTRAIT };

const THREE_LEVEL = 'three-level';
const threeLevelSources: Record<string, string> = {
  root: 'graph TD\n A[Client] --> B(mid)',
  mid: 'graph TD\n M1[Start] --> M2(leaf)',
  leaf: 'graph TD\n L1[x] --> L2[y]'
};

/** Label text of a root node linking to a child, which the zoomed-out view must show. */
const rootLinkLabels: Record<string, string> = {
  'test-diagrams': 'auth',
  'c4-banking': 'Internet Banking System',
  [THREE_LEVEL]: 'mid'
};

/** Targets per presentation, known when the tests are declared: the fixture oracles' links, and the chain's. */
const targetsOf: Record<string, string[]> = {
  ...Object.fromEntries(
    Object.entries(fixtureSets).map(([setName, { expectedPath }]) => [
      setName,
      diagramTargets(fs.readFileSync(expectedPath, 'utf8'))
    ])
  ),
  [THREE_LEVEL]: ['diagram-mid', 'diagram-leaf']
};

describe('presentation camera in a real browser', () => {
  if (skipE2e) {
    it('frames every view in any window size', { skip: skipE2e }, () => {});
    return;
  }

  let browser: Browser;
  let workDir: string;
  const presentations = new Map<string, { svgPath: string; build: RecordedBuild }>();
  const rootAtDesignSize = new Map<string, Box | null>();

  const addPresentation = (name: string, build: RecordedBuild): void => {
    const svgPath = path.join(workDir, `${name}.svg`);
    fs.writeFileSync(svgPath, build.svg);
    presentations.set(name, { svgPath, build });
  };

  before(async () => {
    browser = await launchBrowser();
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kassandra-camera-'));
    if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });

    for (const [setName, { expectedPath }] of Object.entries(fixtureSets)) {
      const build = await buildFixtureSet(setName);
      assert.equal(build.svg, fs.readFileSync(expectedPath, 'utf8'), `${setName} compiles to its committed oracle`);
      addPresentation(setName, build);
    }
    const threeLevel = await buildFromSources(threeLevelSources, workDir);
    assert.deepEqual(diagramTargets(threeLevel.svg), targetsOf[THREE_LEVEL]);
    addPresentation(THREE_LEVEL, threeLevel);
  });

  after(async () => {
    await browser?.close();
    if (workDir) fs.rmSync(workDir, { recursive: true, force: true });
  });

  const presentation = (name: string) => {
    const found = presentations.get(name);
    if (!found) throw new Error(`${name} was not built`);
    return found;
  };

  const baselineOf = async (name: string): Promise<Box | null> => {
    if (!rootAtDesignSize.has(name)) {
      const page = await openSvg(browser, presentation(name).svgPath, DESIGN_VIEWPORT);
      try {
        rootAtDesignSize.set(name, await rootBox(page));
      } finally {
        await page.close();
      }
    }
    const baseline = rootAtDesignSize.get(name);
    assert.ok(baseline !== undefined, `${name} has no baseline root box`);
    return baseline;
  };

  const withPage = async (name: string, size: WindowSize, caseName: string, check: (page: Page) => Promise<void>) => {
    const page = await openSvg(browser, presentation(name).svgPath, size);
    try {
      await check(page);
      if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `${caseName}.png`) });
    } finally {
      await page.close();
    }
  };

  const scrollFailures = async (page: Page): Promise<Failure[]> =>
    (await isScrollLocked(page)) ? [] : [{ check: 'scroll', detail: 'the document scrolls' }];

  const targetFailures = async (t: TestContext, page: Page, name: string, target: string, size: WindowSize) => {
    const box = await screenBoxIn(page, target, framedBoundsOf(presentation(name).build, target));
    if (box) t.diagnostic(`${name} ${size.width}x${size.height} ${target}: ${describeTargetView(box, size)}`);
    return [
      ...evaluateTargetView(box, size),
      ...evaluateCutOff(await targetNodes(page, target), size),
      ...(await evaluateTargetSurroundings(page)),
      ...(await scrollFailures(page))
    ];
  };

  /**
   * The view of `activeId` at rest: only the active diagram's wrapper and the
   * wrappers enclosing it are drawn, its linking nodes show their labels and, where filled, their
   * own fill over their hidden child, and nothing inside a hidden child takes the pointer.
   */
  const hiddenChildFailures = async (
    t: TestContext,
    page: Page,
    name: string,
    activeId: string | null,
    size: WindowSize
  ) => {
    const labels = await linkLabels(page, activeId);
    for (const label of labels) {
      t.diagnostic(
        `${activeId ?? 'root'} ${size.width}x${size.height} node "${label.text}": fill ${label.fill}, ${label.probes.length} fill probes`
      );
    }
    const canSampleFill =
      activeId !== ROOT_VIEW || name !== rootTooSmallToSample.name || size !== rootTooSmallToSample.size;
    const probes = await pointerProbes(page);
    t.diagnostic(
      `${activeId ?? 'root'} ${size.width}x${size.height}: ${probes.length} pointer probes in hidden children`
    );
    return [
      ...(await evaluateWrapperVisibility(page, activeId)),
      ...(activeId === ROOT_VIEW || labels.length > 0 ? evaluateLinkLabels(labels, size) : []),
      ...(canSampleFill ? evaluateNodeFill(labels, await screenshotPng(page)) : []),
      ...evaluatePointerProbes(probes)
    ];
  };

  for (const name of Object.keys(targetsOf)) {
    for (const size of [...clickThroughSizes, ...directLinkSizes]) {
      const sizeName = `${size.width}x${size.height}`;

      it(`frames ${name}-${sizeName}-initial with every child nested in its node, hidden until targeted`, async (t) => {
        const caseName = `${name}-${sizeName}-initial`;
        await withPage(name, size, caseName, async (page) => {
          const children = await nestedChildren(page, linkNodeFrames(presentation(name).build));
          for (const child of children) {
            const drawn = child.drawnNode ? `${overhang(child.drawnNode, child.frame).toFixed(2)} px` : 'n/a';
            // Reported, not asserted: rounded nodes are paths, so their node frame is estimated from the label.
            t.diagnostic(
              `${caseName} ${child.parentId} > ${child.id}: outside drawn node shape by ${drawn} (reported only)`
            );
          }
          const failures = [
            ...evaluateRootView(await rootBox(page), size, await baselineOf(name)),
            ...evaluateNesting(children),
            ...(await scrollFailures(page))
          ];
          assert.deepEqual(failures, [], `${caseName} is not framed`);
        });
      });
    }

    for (const size of directLinkSizes) {
      const sizeName = `${size.width}x${size.height}`;

      for (const target of targetsOf[name]) {
        it(`frames ${name}-${sizeName}-${target} without hiding the camera`, async (t) => {
          const caseName = `${name}-${sizeName}-${target}`;
          await withPage(name, size, caseName, async (page) => {
            const start = Date.now();
            await page.evaluate((hash) => {
              location.hash = hash;
            }, target);
            const opacities: (string | null)[] = [];
            const sampleTimesMs = [50, 500, CAMERA_SETTLE_MS];
            for (const offsetMs of sampleTimesMs) {
              await sleep(Math.max(0, start + offsetMs - Date.now()));
              opacities.push(await cameraOpacity(page));
            }
            const failures = await targetFailures(t, page, name, target, size);
            if (opacities.some((opacity) => opacity !== '1')) {
              failures.push({
                check: 'opacity',
                detail: `#camera opacity at ${sampleTimesMs.join('/')} ms: ${opacities.join(', ')}`
              });
            }
            assert.deepEqual(failures, [], `${caseName} is not framed`);
          });
        });
      }
    }

    for (const size of clickThroughSizes) {
      const sizeName = `${size.width}x${size.height}`;

      it(`shows ${name}-${sizeName}-root node labels over hidden, inert children (no child drawn until clicked)`, async (t) => {
        await withPage(name, size, `${name}-${sizeName}-root-labels`, async (page) => {
          const texts = (await linkLabels(page, ROOT_VIEW)).map((label) => label.text);
          assert.ok(
            texts.some((text) => text.includes(rootLinkLabels[name])),
            `a root linking node reads "${rootLinkLabels[name]}" (labels: ${JSON.stringify(texts)})`
          );
          assert.deepEqual(
            await hiddenChildFailures(t, page, name, ROOT_VIEW, size),
            [],
            `${name}-${sizeName} root view`
          );
        });
      });

      it(`flies ${name}-${sizeName} into clicked nodes level by level, fading each child in, and back with Reset View`, async (t) => {
        const caseName = `${name}-${sizeName}-click`;
        await withPage(name, size, caseName, async (page) => {
          let active: string | null = ROOT_VIEW;
          for (;;) {
            const next = (await linkLabels(page, active))[0]?.href.slice(1);
            if (!next) break;
            const point = await linkNodeCentre(page, active, next);
            assert.ok(point, `no node of ${active ?? 'the root'} links to ${next}`);
            const hitHref = await page.evaluate(
              ({ x, y }) => document.elementFromPoint(x, y)?.closest('a')?.getAttribute('href') ?? null,
              point
            );
            assert.equal(hitHref, `#${next}`, `the node of ${active ?? 'the root'} linking to ${next} is clickable`);

            const samples = await clickAndSample(page, point, next);
            const timings = [100, 500, 1000, CAMERA_SETTLE_MS]
              .map((ms) => sampleAt(samples, ms))
              .map((sample) => (sample ? `${sample.msSinceClick.toFixed(0)} ms: ${sample.target}` : 'none'));
            t.diagnostic(`${caseName} ${next} opacity ${timings.join(', ')}`);
            assert.equal(await page.evaluate(() => location.hash), `#${next}`);
            assert.deepEqual(evaluateReveal(samples), [], `${next} fades in while the camera stays opaque`);
            assert.deepEqual(await targetFailures(t, page, name, next, size), [], `clicking frames ${next}`);
            assert.deepEqual(await hiddenChildFailures(t, page, name, next, size), [], `${next} view`);
            if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `${caseName}-${next}.png`) });
            active = next;
          }
          assert.ok(active, `${name} root has no linking node`);

          const resetCentre = await resetButtonCentre(page);
          assert.ok(resetCentre, 'no Reset View button');
          await page.mouse.click(resetCentre.x, resetCentre.y);
          await sleep(CAMERA_SETTLE_MS);
          assert.ok(['', '#'].includes(await page.evaluate(() => location.hash)), 'Reset View clears the hash');
          assert.deepEqual(
            evaluateRootView(await rootBox(page), size, await baselineOf(name)),
            [],
            'Reset View restores the initial framing'
          );
          assert.deepEqual(
            await hiddenChildFailures(t, page, name, ROOT_VIEW, size),
            [],
            'Reset View hides every child again'
          );
        });
      });
    }
  }

  it(
    `shows the ${rootTooSmallToSample.name} root nodes in their own fill in a portrait window`,
    { todo: 'needs a portrait camera: root nodes are too small to sample' },
    async () => {
      const { name, size } = rootTooSmallToSample;
      await withPage(name, size, `${name}-portrait-root-fill`, async (page) => {
        assert.deepEqual(evaluateNodeFill(await linkLabels(page, ROOT_VIEW), await screenshotPng(page)), []);
      });
    }
  );

  const hoverCase = { name: 'c4-banking', target: 'diagram-internet-banking-system', child: 'diagram-component' };
  it(`outlines a hovered node at most ${MAX_HOVER_OUTLINE_PX} px wide at the ${hoverCase.target} zoom (1200x800)`, async (t) => {
    const { name, target } = hoverCase;
    await withPage(name, DESIGN_VIEWPORT, `${name}-1200x800-hover-${target}`, async (page) => {
      await page.evaluate((hash) => {
        location.hash = hash;
      }, target);
      await sleep(CAMERA_SETTLE_MS);
      // The parent's own content is hidden under the target, so the node to hover is the target's own.
      const point = await linkNodeCentre(page, target, hoverCase.child);
      assert.ok(point, `no node of ${target} links to ${hoverCase.child}`);
      await page.mouse.move(point.x, point.y);
      const outlines = await hoverOutlines(page);
      for (const outline of outlines) t.diagnostic(`${name} hover ${target}: ${JSON.stringify(outline)}`);
      assert.ok(outlines.length > 0, 'the hover rule outlines nothing');
      for (const outline of outlines) {
        assert.equal(outline.vectorEffect, 'non-scaling-stroke', `${outline.element} outline scales with the camera`);
        assert.ok(
          outline.screenPx <= MAX_HOVER_OUTLINE_PX,
          `${outline.element} outline is ${outline.screenPx.toFixed(1)} px wide`
        );
      }
    });
  });
});

/**
 * Real-browser check of the CSS camera and the always-visible nesting.
 *
 * Presentations: each fixture set (compiled from its committed renders, which must equal its
 * committed oracle) and a three-level chain root -> mid -> leaf rendered once with the real
 * MermaidSession. Each is opened as a file:// URL in windows of 1200x800, 1920x1080, 800x1200
 * and 600x600.
 * - initial view: the root diagram's box is its nested `<svg>` viewport mapped through its screen
 *   CTM (see `rootBox`). It must lie inside the window, be centred within 3%, and be drawn at its
 *   1200x800 size times min(W/1200, H/800), within 2% (the design space scales uniformly).
 *   Seamless nesting: every nested child wrapper has computed opacity 1 and its own frame (its
 *   backdrop, the child's viewBox) lies inside the node frame it is fitted into, within 1 px;
 *   there is no `.fullscreen-diagram`.
 * - target: `location.hash` is set; `#camera` must keep opacity 1 at 50, 500 and 1500 ms. After
 *   1500 ms the camera rule's framed bounds (a leaf's group named after it, else the target's
 *   content bounds enclosed with its node frames), mapped through the screen CTM of the first
 *   `#<id>` wrapper, must lie inside the window, be centred within 5% and span 95% of the design
 *   area (CHILD_CAMERA_FIT_PADDING) within 2% along their limiting dimension (`designAreaFill`: the
 *   design area is the 1200x800 space scaled by `designScale`, so in 800x1200 it is 800x533; the
 *   window fill is reported next to it).
 *   Nothing cut off: every drawn node of the target's visible instance (the first `#<id>`) lies
 *   inside the window within 1% of its size per axis. The nodes are chosen in the browser as the
 *   parser chooses them (`.node` elements, else every `g` with text and a rect/circle/polygon/
 *   ellipse), excluding nested child wrappers and their contents; each node's box is its
 *   `getBBox()` mapped through its own screen CTM (instance CTM times node transforms), so it is
 *   what is drawn, not the plan's estimated node frame (see `targetNodes`).
 * - click (1200x800): a real mouse click on the first root-level node linking to a child sets
 *   that hash and frames it as above; a click on Reset View clears the hash and restores the
 *   initial framing (centred within 3%).
 * - hover (kassandra-c4, 1200x800, at the Example zoom): the mouse rests on the root-level node
 *   linking to the target, whose rect encloses the whole view; every outline the hover rule draws
 *   must be `vector-effect: non-scaling-stroke` and at most 4 screen px wide (stroke width times
 *   the shape's screen CTM scale unless the stroke does not scale; about 33 px without it).
 * - the document never scrolls: `scrollTo(10000, 10000)` leaves the scroll offsets at 0.
 * Each target case reports its measurements as a test diagnostic; each initial case reports how far
 * each nested child's frame reaches outside the drawn node shape (rounded flowchart nodes are
 * paths, whose node frame is estimated from the label; not checked).
 * Set KASSANDRA_E2E_SHOTS=<dir> to save a PNG per case as <set>-<WxH>-<target>.png.
 */
import { after, before, describe, it } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Browser, Page } from 'puppeteer';
import { BuildPresentation, PresentationWriter } from '../../src/application';
import { DESIGN_VIEWPORT } from '../../src/domain';
import {
  CheerioSvgParser,
  FsDiagramSource,
  FsLinkManifestSource,
  MermaidSession,
  SvgPresentationEmitter
} from '../../src/infrastructure';
import {
  Box,
  CAMERA_SETTLE_MS,
  cameraOpacity,
  CompiledPresentation,
  compilePresentation,
  countFullscreenDiagrams,
  describeTargetView,
  diagramTargets,
  evaluateNesting,
  evaluateRootView,
  evaluateCutOff,
  evaluateTargetView,
  Failure,
  framedBoundsOf,
  hoverOutlines,
  MAX_HOVER_OUTLINE_PX,
  pointOverRootLinkNode,
  isScrollLocked,
  launchBrowser,
  linkNodeFrames,
  nestedChildren,
  openSvg,
  overhang,
  resetButtonCentre,
  rootBox,
  rootLinkNodeCentre,
  screenBoxIn,
  targetNodes,
  WindowSize
} from './svg-page';

const repoRoot = path.resolve(__dirname, '..', '..');
const runE2e = process.env.KASSANDRA_E2E === '1';
const shotsDir = process.env.KASSANDRA_E2E_SHOTS;
const fixturesDir = path.join(repoRoot, 'test', 'fixtures');
const fixtureSets: Record<string, { root: string; order: string[] }> = JSON.parse(
  fs.readFileSync(path.join(fixturesDir, 'sets.json'), 'utf8')
);
const fixtureSourceDirs: Record<string, string> = {
  'test-diagrams': path.join(repoRoot, 'test-diagrams'),
  'kassandra-c4': path.join(repoRoot, '.kassandra-c4')
};
const windowSizes: WindowSize[] = [
  DESIGN_VIEWPORT,
  { width: 1920, height: 1080 },
  { width: 800, height: 1200 },
  { width: 600, height: 600 }
];

const THREE_LEVEL = 'three-level';
const threeLevelSources: Record<string, string> = {
  root: 'graph TD\n A[Client] --> B(mid)',
  mid: 'graph TD\n M1[Start] --> M2(leaf)',
  leaf: 'graph TD\n L1[x] --> L2[y]'
};

/** Targets per presentation, known when the tests are declared: the fixture oracles' links, and the chain's. */
const targetsOf: Record<string, string[]> = {
  ...Object.fromEntries(
    Object.keys(fixtureSets).map((setName) => [
      setName,
      diagramTargets(fs.readFileSync(path.join(fixturesDir, 'expected', `${setName}.svg`), 'utf8'))
    ])
  ),
  [THREE_LEVEL]: ['diagram-mid', 'diagram-leaf']
};

class CapturingWriter implements PresentationWriter {
  svg = '';

  async write(_outputPath: string, svg: string): Promise<void> {
    this.svg = svg;
  }
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));

describe('presentation camera in a real browser', () => {
  if (!runE2e) {
    it('frames every view in any window size', { skip: 'set KASSANDRA_E2E=1 to run' }, () => {});
    return;
  }

  let browser: Browser;
  let workDir: string;
  const presentations = new Map<string, { svgPath: string; compiled: CompiledPresentation }>();
  const rootAtDesignSize = new Map<string, Box | null>();

  /** Renders the three-level chain with the real MermaidSession and builds it through BuildPresentation. */
  const buildThreeLevel = async (): Promise<{ svgPath: string; compiled: CompiledPresentation }> => {
    const sourceDir = path.join(workDir, THREE_LEVEL);
    const renderDir = path.join(workDir, `${THREE_LEVEL}-rendered`);
    fs.mkdirSync(sourceDir);
    for (const [name, source] of Object.entries(threeLevelSources)) {
      fs.writeFileSync(path.join(sourceDir, `${name}.mmd`), source);
    }
    const puppeteerConfig = JSON.parse(fs.readFileSync(path.join(repoRoot, 'puppeteer-config.json'), 'utf8'));
    const session = await MermaidSession.open(renderDir, { puppeteerConfig });
    const writer = new CapturingWriter();
    try {
      await new BuildPresentation({
        source: new FsDiagramSource(sourceDir),
        linkManifest: new FsLinkManifestSource(sourceDir),
        renderer: session,
        parser: new CheerioSvgParser(),
        emitter: new SvgPresentationEmitter(),
        writer
      }).execute({ rootName: 'root', outputPath: `${THREE_LEVEL}.svg` });
    } finally {
      await session.close();
    }
    const entries = await new FsDiagramSource(sourceDir).listDiagrams();
    const compiled = await compilePresentation(
      entries.map((entry) => path.join(renderDir, `${entry.name}.svg`)),
      sourceDir,
      'root'
    );
    assert.equal(compiled.svg, writer.svg, 'the plan used for measuring is the one BuildPresentation emitted');
    assert.deepEqual(diagramTargets(compiled.svg), targetsOf[THREE_LEVEL]);
    const svgPath = path.join(workDir, `${THREE_LEVEL}.svg`);
    fs.writeFileSync(svgPath, compiled.svg);
    return { svgPath, compiled };
  };

  before(async () => {
    browser = await launchBrowser();
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kassandra-camera-'));
    if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });

    for (const [setName, { root, order }] of Object.entries(fixtureSets)) {
      const compiled = await compilePresentation(
        order.map((name) => path.join(fixturesDir, 'rendered', setName, `${name}.svg`)),
        fixtureSourceDirs[setName],
        root
      );
      const oracle = fs.readFileSync(path.join(fixturesDir, 'expected', `${setName}.svg`), 'utf8');
      assert.equal(compiled.svg, oracle, `${setName} compiles to its committed oracle`);
      const svgPath = path.join(workDir, `${setName}.svg`);
      fs.writeFileSync(svgPath, compiled.svg);
      presentations.set(setName, { svgPath, compiled });
    }
    presentations.set(THREE_LEVEL, await buildThreeLevel());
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
    return rootAtDesignSize.get(name)!;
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
    const box = await screenBoxIn(page, target, framedBoundsOf(presentation(name).compiled, target));
    if (box) t.diagnostic(`${name} ${size.width}x${size.height} ${target}: ${describeTargetView(box, size)}`);
    return [
      ...evaluateTargetView(box, size),
      ...evaluateCutOff(await targetNodes(page, target), size),
      ...(await scrollFailures(page))
    ];
  };

  for (const name of Object.keys(targetsOf)) {
    for (const size of windowSizes) {
      const sizeName = `${size.width}x${size.height}`;

      it(`frames ${name}-${sizeName}-initial with every child nested in its node, hidden until targeted (S7)`, async (t) => {
        const caseName = `${name}-${sizeName}-initial`;
        await withPage(name, size, caseName, async (page) => {
          const children = await nestedChildren(page, linkNodeFrames(presentation(name).compiled));
          for (const child of children) {
            const drawn = child.drawnNode ? `${overhang(child.drawnNode, child.frame).toFixed(2)} px` : 'n/a';
            t.diagnostic(`${caseName} ${child.parentId} > ${child.id}: outside drawn node shape by ${drawn} (reported only)`);
          }
          const failures = [
            ...evaluateRootView(await rootBox(page), size, await baselineOf(name)),
            ...evaluateNesting(children),
            ...(await scrollFailures(page))
          ];
          const fullscreen = await countFullscreenDiagrams(page);
          if (fullscreen > 0) failures.push({ check: 'shown', detail: `${fullscreen} .fullscreen-diagram elements` });
          assert.deepEqual(failures, [], `${caseName} is not framed`);
        });
      });

      for (const target of targetsOf[name]) {
        it(`frames ${name}-${sizeName}-${target} without hiding the camera`, async (t) => {
          const caseName = `${name}-${sizeName}-${target}`;
          await withPage(name, size, caseName, async (page) => {
            const start = Date.now();
            await page.evaluate((hash) => {
              location.hash = hash;
            }, target);
            const opacities: (string | null)[] = [];
            for (const at of [50, 500, CAMERA_SETTLE_MS]) {
              await delay(start + at - Date.now());
              opacities.push(await cameraOpacity(page));
            }
            const failures = await targetFailures(t, page, name, target, size);
            if (opacities.some((opacity) => opacity !== '1')) {
              failures.push({ check: 'opacity', detail: `#camera opacity at 50/500/1500 ms: ${opacities.join(', ')}` });
            }
            assert.deepEqual(failures, [], `${caseName} is not framed`);
          });
        });
      }
    }

    it(`flies ${name} into a clicked node and back with Reset View (1200x800)`, async (t) => {
      const { compiled } = presentation(name);
      const target = compiled.diagrams.find(
        (diagram) => diagram.name === compiled.plan.links.find((link) => link.parentName === compiled.plan.rootName)!.childName
      )!.targetId;
      const size = DESIGN_VIEWPORT;
      await withPage(name, size, `${name}-1200x800-click-${target}`, async (page) => {
        const nodeCentre = await rootLinkNodeCentre(page, target);
        assert.ok(nodeCentre, `no root node links to ${target}`);
        await page.mouse.click(nodeCentre.x, nodeCentre.y);
        await delay(CAMERA_SETTLE_MS);
        assert.equal(await page.evaluate(() => location.hash), `#${target}`);
        assert.deepEqual(await targetFailures(t, page, name, target, size), [], `clicking frames ${target}`);

        const resetCentre = await resetButtonCentre(page);
        assert.ok(resetCentre, 'no Reset View button');
        await page.mouse.click(resetCentre.x, resetCentre.y);
        await delay(CAMERA_SETTLE_MS);
        assert.ok(['', '#'].includes(await page.evaluate(() => location.hash)), 'Reset View clears the hash');
        assert.deepEqual(
          evaluateRootView(await rootBox(page), size, await baselineOf(name)),
          [],
          'Reset View restores the initial framing'
        );
      });
    });
  }

  const hoverCase = { name: 'kassandra-c4', target: 'diagram-Example System' };
  it(`outlines a hovered node at most ${MAX_HOVER_OUTLINE_PX} px wide at the ${hoverCase.target} zoom (1200x800)`, async (t) => {
    const { name, target } = hoverCase;
    await withPage(name, DESIGN_VIEWPORT, `${name}-1200x800-hover-${target}`, async (page) => {
      await page.evaluate((hash) => {
        location.hash = hash;
      }, target);
      await delay(CAMERA_SETTLE_MS);
      const point = await pointOverRootLinkNode(page, target);
      assert.ok(point, `no point of the window lies over the root node linking to ${target}`);
      await page.mouse.move(point.x, point.y);
      const outlines = await hoverOutlines(page);
      for (const outline of outlines) t.diagnostic(`${name} hover ${target}: ${JSON.stringify(outline)}`);
      assert.ok(outlines.length > 0, 'the hover rule outlines nothing');
      for (const outline of outlines) {
        assert.equal(outline.vectorEffect, 'non-scaling-stroke', `${outline.element} outline scales with the camera`);
        assert.ok(outline.screenPx <= MAX_HOVER_OUTLINE_PX, `${outline.element} outline is ${outline.screenPx.toFixed(1)} px wide`);
      }
    });
  });
});

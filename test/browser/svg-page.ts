import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';
import type { Browser, LaunchOptions, Page } from 'puppeteer';
import {
  Bounds,
  CHILD_CAMERA_FIT_PADDING,
  CHROME_BAND_HEIGHT,
  Diagram,
  DESIGN_VIEWPORT,
  planPresentation,
  PresentationPlan,
  resolveLinkManifest
} from '../../src/domain';
import { CheerioSvgParser, FsLinkManifestSource, SvgPresentationEmitter } from '../../src/infrastructure';

const repoRoot = path.resolve(__dirname, '..', '..');

export interface WindowSize {
  readonly width: number;
  readonly height: number;
}

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Headless Chrome with the repository's puppeteer-config.json, as the CLI launches it. */
export async function launchBrowser(): Promise<Browser> {
  const config = JSON.parse(fs.readFileSync(path.join(repoRoot, 'puppeteer-config.json'), 'utf8')) as LaunchOptions;
  const { default: puppeteer } = await import('puppeteer');
  return puppeteer.launch({ headless: 'shell', ...config });
}

/**
 * Opens `svgPath` as a standalone SVG document (file:// URL) in a window of `size`. tsx (esbuild
 * keepNames) wraps named functions in `__name(...)`, also inside `page.evaluate` callbacks, so the
 * page gets an identity `__name`.
 */
export async function openSvg(browser: Browser, svgPath: string, size: WindowSize): Promise<Page> {
  const page = await browser.newPage();
  await page.setViewport({ width: size.width, height: size.height });
  await page.evaluateOnNewDocument('globalThis.__name = (fn) => fn');
  await page.goto(pathToFileURL(svgPath).href, { waitUntil: 'load' });
  return page;
}

/** Every `href="#..."` diagram target in the SVG, in first-appearance order. */
export function diagramTargets(svg: string): string[] {
  return [...new Set([...svg.matchAll(/href="#(diagram-[^"]+)"/g)].map((match) => match[1]))];
}

/** Scale at which a `preserveAspectRatio="xMidYMid meet"` design space fills the window. */
export function designScale(size: WindowSize): number {
  return Math.min(size.width / DESIGN_VIEWPORT.width, size.height / DESIGN_VIEWPORT.height);
}

/**
 * Screen box of the root diagram: its nested `<svg>` viewport (the viewBox corners mapped through
 * the element's screen CTM, which includes the CSS camera transform).
 */
export async function rootBox(page: Page): Promise<Box | null> {
  return page.evaluate(() => {
    const svg = document.querySelector<SVGSVGElement>('#camera > svg');
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return null;
    const viewBox = svg.viewBox.baseVal;
    const local =
      viewBox && viewBox.width > 0
        ? viewBox
        : { x: 0, y: 0, width: svg.width.baseVal.value, height: svg.height.baseVal.value };
    const topLeft = new DOMPoint(local.x, local.y).matrixTransform(ctm);
    const bottomRight = new DOMPoint(local.x + local.width, local.y + local.height).matrixTransform(ctm);
    return { x: topLeft.x, y: topLeft.y, width: bottomRight.x - topLeft.x, height: bottomRight.y - topLeft.y };
  });
}

/** True when the document cannot be scrolled in either direction. */
export async function isScrollLocked(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    window.scrollTo(10000, 10000);
    const locked = window.scrollX === 0 && window.scrollY === 0;
    window.scrollTo(0, 0);
    return locked;
  });
}

/**
 * Centre offset of `box` from the centre of the fit area (the design space below the chrome band,
 * scaled by `designScale` and centred in the window), as a fraction of the window size per axis.
 */
export function centreOffset(box: Box, size: WindowSize): { x: number; y: number } {
  const areaCentreY = size.height / 2 + (CHROME_BAND_HEIGHT / 2) * designScale(size);
  return {
    x: (box.x + box.width / 2 - size.width / 2) / size.width,
    y: (box.y + box.height / 2 - areaCentreY) / size.height
  };
}

/** Screen y of the bottom of the chrome band: no diagram may start above it. */
export function bandBottom(size: WindowSize): number {
  const scale = designScale(size);
  return (size.height - DESIGN_VIEWPORT.height * scale) / 2 + CHROME_BAND_HEIGHT * scale;
}

export function isInside(box: Box, size: WindowSize): boolean {
  const epsilon = 0.5;
  return (
    box.x >= -epsilon &&
    box.y >= -epsilon &&
    box.x + box.width <= size.width + epsilon &&
    box.y + box.height <= size.height + epsilon
  );
}

/** The camera transition lasts 1 s. */
export const CAMERA_SETTLE_MS = 1500;
export const ROOT_CENTRE_TOLERANCE = 0.03;
export const TARGET_CENTRE_TOLERANCE = 0.05;
/** The root's on-screen size must be its 1200x800 size times `designScale`, within this fraction. */
export const FIT_TOLERANCE = 0.02;
/**
 * A target's framed bounds must span this fraction of the design area on screen (see
 * `designAreaFill`), within FIT_TOLERANCE: the camera fits them into the design space padded by
 * CHILD_CAMERA_FIT_PADDING (0.95 since S6c, raised from 0.85 so a whole target diagram is drawn
 * about as large as the old overlay drew a part of it), and no target here hits a zoom clamp.
 */
export const TARGET_FILL = CHILD_CAMERA_FIT_PADDING;
/** Screen pixels a nested child's frame may exceed its node frame by. */
export const NESTING_TOLERANCE_PX = 1;

export type Check =
  | 'shown'
  | 'inside'
  | 'centre'
  | 'fit'
  | 'fill'
  | 'scroll'
  | 'nesting'
  | 'opacity'
  | 'hash'
  | 'cutoff'
  | 'label'
  | 'pixel'
  | 'pointer'
  | 'reveal'
  | 'bleed'
  | 'chrome';

export interface Failure {
  readonly check: Check;
  readonly detail: string;
}

/**
 * Chrome check at rest in a target view: nothing of the target's ancestors shows (every painted,
 * visible graphics element of the camera lies inside the `:target` wrapper) and the visible
 * navigation pill touches no painted element of the diagram.
 */
export async function evaluateTargetSurroundings(page: Page): Promise<Failure[]> {
  const found = await page.evaluate(() => {
    const target = document.querySelector(':target');
    const outside: string[] = [];
    const rects: { left: number; top: number; right: number; bottom: number }[] = [];
    const skipped = 'defs, marker, clipPath, symbol, style, title, desc, mask';
    for (const element of document.querySelectorAll(
      '#camera path, #camera rect, #camera circle, #camera ellipse, #camera polygon, #camera polyline, #camera line, #camera text, #camera image, #camera foreignObject'
    )) {
      if (element.closest(skipped) || element.matches('.child-diagram-cover, .child-diagram-backdrop')) continue;
      if (getComputedStyle(element).visibility !== 'visible') continue;
      let opacity = 1;
      for (let node: Element | null = element; node; node = node.parentElement) {
        opacity *= Number(getComputedStyle(node).opacity);
      }
      if (opacity < 0.5) continue;
      const box = element.getBoundingClientRect();
      if (box.width === 0 && box.height === 0) continue;
      rects.push(box);
      if (target && !target.contains(element))
        outside.push(`${element.tagName}.${element.getAttribute('class') ?? ''}`);
    }
    const pill = Array.from(document.querySelectorAll('.nav-title'))
      .filter((title) => Number(getComputedStyle(title).opacity) > 0.5 && getComputedStyle(title).display !== 'none')
      .map((title) => title.querySelector('rect')?.getBoundingClientRect())[0];
    const touched = pill
      ? rects.filter(
          (box) => box.left < pill.right && box.right > pill.left && box.top < pill.bottom && box.bottom > pill.top
        ).length
      : 0;
    return { outside, touched };
  });
  const failures: Failure[] = [];
  if (found.outside.length > 0) {
    failures.push({
      check: 'bleed',
      detail: `${found.outside.length} elements outside the target show: ${found.outside.slice(0, 3).join(', ')}`
    });
  }
  if (found.touched > 0)
    failures.push({ check: 'chrome', detail: `the pill covers ${found.touched} diagram elements` });
  return failures;
}

export const percent = (fraction: number): string => `${(fraction * 100).toFixed(2)}%`;

const boxText = (box: Box): string =>
  `box x=${box.x.toFixed(1)} y=${box.y.toFixed(1)} w=${box.width.toFixed(1)} h=${box.height.toFixed(1)}`;

/** The presentation of rendered diagrams and the plan it was emitted from. */
export interface CompiledPresentation {
  readonly svg: string;
  readonly plan: PresentationPlan;
  readonly diagrams: readonly Diagram[];
}

/**
 * Compiles rendered diagram SVGs (in catalog order) with the real parser, link manifest,
 * planner and emitter, as BuildPresentation does after rendering.
 */
export async function compilePresentation(
  svgPaths: readonly string[],
  manifestDir: string,
  rootName: string
): Promise<CompiledPresentation> {
  const parsed = await new CheerioSvgParser().parse(svgPaths);
  const manifest = await new FsLinkManifestSource(manifestDir).load();
  const plan = planPresentation(parsed.diagrams, rootName, resolveLinkManifest(manifest, parsed.diagrams));
  return { svg: new SvgPresentationEmitter().emit(parsed, plan), plan, diagrams: parsed.diagrams };
}

/** The bounds the camera frames for `targetId`, in the target diagram's own coordinates. */
export function framedBoundsOf(compiled: CompiledPresentation, targetId: string): Bounds {
  const rule = compiled.plan.cameraRules.find((cameraRule) => cameraRule.targetId === targetId);
  if (!rule) throw new Error(`no camera rule for ${targetId}`);
  return rule.framedBounds;
}

/**
 * Screen box of `bounds`, given in the coordinates of the first element with id `id` (the element
 * `:target` matches and the camera frames), mapped corner by corner through its screen CTM.
 */
export async function screenBoxIn(page: Page, id: string, bounds: Bounds): Promise<Box | null> {
  return page.evaluate(
    (elementId, local) => {
      const element = document.getElementById(elementId) as unknown as SVGGraphicsElement | null;
      const ctm = element?.getScreenCTM();
      if (!ctm) return null;
      const corners = [
        new DOMPoint(local.x, local.y),
        new DOMPoint(local.x + local.width, local.y),
        new DOMPoint(local.x, local.y + local.height),
        new DOMPoint(local.x + local.width, local.y + local.height)
      ].map((corner) => corner.matrixTransform(ctm));
      const xs = corners.map((corner) => corner.x);
      const ys = corners.map((corner) => corner.y);
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
    },
    id,
    bounds
  );
}

export async function cameraOpacity(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const camera = document.getElementById('camera');
    return camera ? getComputedStyle(camera).opacity : null;
  });
}

export async function countFullscreenDiagrams(page: Page): Promise<number> {
  return page.evaluate(() => document.querySelectorAll('.fullscreen-diagram').length);
}

/**
 * Node frames of every link, in the parent diagram's coordinates, keyed by
 * `<parent target id> <child target id>` in node order: the order of the parent's anchors to that
 * child and of the wrappers the emitter appends for them.
 */
export function linkNodeFrames(compiled: CompiledPresentation): Record<string, Bounds[]> {
  const byName = new Map(compiled.diagrams.map((diagram) => [diagram.name, diagram]));
  const frames: Record<string, Bounds[]> = {};
  for (const link of compiled.plan.links) {
    const parent = byName.get(link.parentName);
    const child = byName.get(link.childName);
    if (!parent || !child) throw new Error(`Link ${link.parentName} -> ${link.childName} names an uncompiled diagram`);
    const { frame, translate } = parent.nodes[link.nodeIndex];
    const key = `${parent.targetId} ${child.targetId}`;
    (frames[key] ??= []).push({
      x: translate.x + frame.x,
      y: translate.y + frame.y,
      width: frame.width,
      height: frame.height
    });
  }
  return frames;
}

export interface NestedChild {
  readonly id: string;
  readonly parentId: string;
  readonly opacity: string;
  /** The child's own frame on screen: its backdrop rect (its viewBox) mapped through the wrapper's screen CTM. */
  readonly frame: Box;
  /** The node frame it is fitted into, mapped through the parent diagram's screen CTM. */
  readonly nodeFrame: Box | null;
  /** Client rect of the drawn node shape (first `.label-container, .basic, rect, circle, polygon` of its anchor). */
  readonly drawnNode: Box | null;
}

/**
 * Every nested child wrapper in the document. The k-th wrapper with a given id directly inside
 * a parent diagram belongs to the k-th node of that parent linking to it (`linkNodeFrames`).
 */
export async function nestedChildren(page: Page, nodeFrames: Record<string, Bounds[]>): Promise<NestedChild[]> {
  return page.evaluate((framesByLink) => {
    const mapped = (matrix: DOMMatrix, local: { x: number; y: number; width: number; height: number }) => {
      const topLeft = new DOMPoint(local.x, local.y).matrixTransform(matrix);
      const bottomRight = new DOMPoint(local.x + local.width, local.y + local.height).matrixTransform(matrix);
      return { x: topLeft.x, y: topLeft.y, width: bottomRight.x - topLeft.x, height: bottomRight.y - topLeft.y };
    };
    return Array.from(document.querySelectorAll<SVGGElement>('g.child-diagram')).map((wrapper) => {
      const parent = wrapper.parentElement as unknown as SVGGraphicsElement;
      const siblings = Array.from(parent.children).filter((child) => child.id === wrapper.id);
      const index = siblings.indexOf(wrapper);
      const backdrop = wrapper.querySelector<SVGRectElement>(':scope > rect.child-diagram-backdrop');
      const wrapperCtm = wrapper.getScreenCTM();
      const parentCtm = parent.getScreenCTM();
      if (!backdrop || !wrapperCtm || !parentCtm)
        throw new Error(`Child wrapper #${wrapper.id} has no backdrop or CTM`);
      const nodeFrame = framesByLink[`${parent.id} ${wrapper.id}`]?.[index];
      const anchors = Array.from(parent.querySelectorAll(`a[href="#${wrapper.id}"]`)).filter(
        (anchor) => anchor.closest('g.child-diagram, svg') === parent
      );
      const shape = anchors[index]?.querySelector('.label-container, .basic, rect, circle, polygon');
      const drawn = shape?.getBoundingClientRect();
      return {
        id: wrapper.id,
        parentId: parent.id,
        opacity: getComputedStyle(wrapper).opacity,
        frame: mapped(wrapperCtm, {
          x: backdrop.x.baseVal.value,
          y: backdrop.y.baseVal.value,
          width: backdrop.width.baseVal.value,
          height: backdrop.height.baseVal.value
        }),
        nodeFrame: nodeFrame ? mapped(parentCtm, nodeFrame) : null,
        drawnNode: drawn ? { x: drawn.x, y: drawn.y, width: drawn.width, height: drawn.height } : null
      };
    });
  }, nodeFrames);
}

/** How far `inner` reaches outside `outer`, in pixels (0 when inside). */
export function overhang(outer: Box, inner: Box): number {
  return Math.max(
    0,
    outer.x - inner.x,
    outer.y - inner.y,
    inner.x + inner.width - (outer.x + outer.width),
    inner.y + inner.height - (outer.y + outer.height)
  );
}

/**
 * Nesting in the initial view: every nested child is hidden (opacity 0; since S7 a child stays
 * hidden until it is targeted, so its parent node shows its own label) and lies inside the node
 * frame it is fitted into.
 */
export function evaluateNesting(children: readonly NestedChild[]): Failure[] {
  const failures: Failure[] = [];
  for (const child of children) {
    const name = `${child.parentId} > ${child.id}`;
    if (child.opacity !== '0') {
      failures.push({
        check: 'opacity',
        detail: `${name} has opacity ${child.opacity} (hidden until targeted since S7)`
      });
    }
    if (!child.nodeFrame) {
      failures.push({ check: 'nesting', detail: `${name} has no node frame` });
    } else if (overhang(child.nodeFrame, child.frame) > NESTING_TOLERANCE_PX) {
      failures.push({
        check: 'nesting',
        detail: `${name} ${boxText(child.frame)} leaves its node frame ${boxText(child.nodeFrame)}`
      });
    }
  }
  return failures;
}

/**
 * Screen centre of the drawn shape of the first node of the active diagram linking to `targetId`:
 * the root diagram when `activeId` is null, else the first element with id `activeId` (the
 * instance `:target` matches). Nodes of nested children of the active diagram do not count.
 */
export async function linkNodeCentre(
  page: Page,
  activeId: string | null,
  targetId: string
): Promise<{ x: number; y: number } | null> {
  return page.evaluate(
    (active, id) => {
      const instance = active ? document.getElementById(active) : document.querySelector('#camera > svg');
      const anchor = Array.from(document.querySelectorAll(`a[href="#${id}"]`)).find(
        (candidate) => candidate.closest('g.child-diagram, svg') === instance
      );
      const rect = anchor?.querySelector('.label-container, .basic, rect, circle, polygon')?.getBoundingClientRect();
      return rect ? { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 } : null;
    },
    activeId,
    targetId
  );
}

export async function resetButtonCentre(page: Page): Promise<{ x: number; y: number } | null> {
  return page.evaluate(() => {
    const rect = document.querySelector('#master-svg > a[href="#"] rect')?.getBoundingClientRect();
    return rect ? { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 } : null;
  });
}

/**
 * Fraction of the design area the box spans along its limiting dimension: the larger of its
 * width over the design area's on-screen width and its height over the on-screen height. The
 * design area is the 1200x800 design space without the chrome band, scaled by `designScale`
 * (the whole window below the band at 1200x800, letterboxed otherwise): the camera fits targets
 * into it and cannot depend on the window aspect.
 */
export function designAreaFill(box: Box, size: WindowSize): number {
  const scale = designScale(size);
  return Math.max(
    box.width / (DESIGN_VIEWPORT.width * scale),
    box.height / ((DESIGN_VIEWPORT.height - CHROME_BAND_HEIGHT) * scale)
  );
}

/** The same along the window itself, reported next to `designAreaFill`. */
export function windowFill(box: Box, size: WindowSize): number {
  return Math.max(box.width / size.width, box.height / size.height);
}

/** Initial view: the root viewport is inside the window, centred within 3% and drawn at its design size times `designScale`. */
export function evaluateRootView(box: Box | null, size: WindowSize, rootAtDesignSize: Box | null): Failure[] {
  if (!box) return [{ check: 'shown', detail: 'no root diagram' }];
  const failures: Failure[] = [];
  if (!isInside(box, size))
    failures.push({ check: 'inside', detail: `${boxText(box)} leaves ${size.width}x${size.height}` });
  if (box.y < bandBottom(size) - 0.5)
    failures.push({
      check: 'inside',
      detail: `${boxText(box)} starts above the chrome band (${bandBottom(size).toFixed(1)})`
    });
  const offset = centreOffset(box, size);
  if (Math.abs(offset.x) > ROOT_CENTRE_TOLERANCE || Math.abs(offset.y) > ROOT_CENTRE_TOLERANCE) {
    failures.push({
      check: 'centre',
      detail: `centre off by x=${percent(offset.x)} y=${percent(offset.y)} (limit ${percent(ROOT_CENTRE_TOLERANCE)}), ${boxText(box)}`
    });
  }
  if (rootAtDesignSize) {
    const scale = designScale(size);
    const expectedWidth = rootAtDesignSize.width * scale;
    const expectedHeight = rootAtDesignSize.height * scale;
    const widthError = box.width / expectedWidth - 1;
    const heightError = box.height / expectedHeight - 1;
    if (Math.abs(widthError) > FIT_TOLERANCE || Math.abs(heightError) > FIT_TOLERANCE) {
      failures.push({
        check: 'fit',
        detail: `size ${box.width.toFixed(1)}x${box.height.toFixed(1)}, expected ${expectedWidth.toFixed(1)}x${expectedHeight.toFixed(1)} (w ${percent(widthError)}, h ${percent(heightError)}, limit ${percent(FIT_TOLERANCE)})`
      });
    }
  }
  return failures;
}

/** Target view: the framed bounds are inside the window, centred within 5% and fill TARGET_FILL of the design area. */
export function evaluateTargetView(box: Box | null, size: WindowSize): Failure[] {
  if (!box) return [{ check: 'shown', detail: 'the target is not in the document' }];
  const failures: Failure[] = [];
  if (!isInside(box, size))
    failures.push({ check: 'inside', detail: `${boxText(box)} leaves ${size.width}x${size.height}` });
  if (box.y < bandBottom(size) - 0.5)
    failures.push({
      check: 'inside',
      detail: `${boxText(box)} starts above the chrome band (${bandBottom(size).toFixed(1)})`
    });
  const offset = centreOffset(box, size);
  if (Math.abs(offset.x) > TARGET_CENTRE_TOLERANCE || Math.abs(offset.y) > TARGET_CENTRE_TOLERANCE) {
    failures.push({
      check: 'centre',
      detail: `centre off by x=${percent(offset.x)} y=${percent(offset.y)} (limit ${percent(TARGET_CENTRE_TOLERANCE)}), ${boxText(box)}`
    });
  }
  const fill = designAreaFill(box, size);
  if (Math.abs(fill - TARGET_FILL) > FIT_TOLERANCE) {
    failures.push({
      check: 'fill',
      detail: `fills ${percent(fill)} of the design area (expected ${percent(TARGET_FILL)} within ${percent(FIT_TOLERANCE)}), ${boxText(box)}`
    });
  }
  return failures;
}

/** How far, as a fraction of the window size per axis, a target node may reach outside the window. */
export const CUTOFF_TOLERANCE = 0.01;

export interface DrawnNode {
  /** The node's text, for messages. */
  readonly label: string;
  readonly box: Box;
}

/**
 * The drawn nodes of the visible instance of `targetId` (the first element with that id, which
 * `:target` matches and the camera frames), chosen as the parser chooses a diagram's nodes:
 * its `.node` elements, else every `g` holding non-empty `text`/`foreignObject` text and a rect,
 * circle, polygon or ellipse. Elements inside a nested child wrapper (`g.child-diagram` below the
 * instance) and the wrappers themselves are excluded. Each box is the node element's `getBBox()`
 * (its drawn geometry in its own coordinates, without stroke) mapped corner by corner through the
 * element's screen CTM, which composes the instance's screen CTM with the node's transforms.
 */
export async function targetNodes(page: Page, targetId: string): Promise<DrawnNode[] | null> {
  return page.evaluate((id) => {
    const instance = document.getElementById(id);
    if (!instance) return null;
    const ownedByInstance = (element: Element): boolean => {
      for (let current = element.parentElement; current && current !== instance; current = current.parentElement) {
        if (current.matches('g.child-diagram')) return false;
      }
      return !element.matches('g.child-diagram');
    };
    const textOf = (element: Element): string =>
      Array.from(element.querySelectorAll('text, foreignObject'))
        .map((label) => label.textContent ?? '')
        .join('')
        .trim();
    let nodes = Array.from(instance.querySelectorAll('.node')).filter(ownedByInstance);
    if (nodes.length === 0) {
      nodes = Array.from(instance.querySelectorAll('g')).filter(
        (group) =>
          ownedByInstance(group) &&
          textOf(group) !== '' &&
          group.querySelector('rect, circle, polygon, ellipse') !== null
      );
    }
    return nodes.map((node) => {
      const graphics = node as unknown as SVGGraphicsElement;
      const local = graphics.getBBox();
      const ctm = graphics.getScreenCTM();
      if (!ctm) throw new Error('Target node has no screen CTM');
      const corners = [
        new DOMPoint(local.x, local.y),
        new DOMPoint(local.x + local.width, local.y),
        new DOMPoint(local.x, local.y + local.height),
        new DOMPoint(local.x + local.width, local.y + local.height)
      ].map((corner) => corner.matrixTransform(ctm));
      const xs = corners.map((corner) => corner.x);
      const ys = corners.map((corner) => corner.y);
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      return {
        label: textOf(node).replace(/\s+/g, ' ').slice(0, 40),
        box: { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
      };
    });
  }, targetId);
}

/** Nothing cut off: every drawn node of the target lies inside the window within CUTOFF_TOLERANCE. */
export function evaluateCutOff(nodes: readonly DrawnNode[] | null, size: WindowSize): Failure[] {
  if (!nodes) return [{ check: 'shown', detail: 'the target is not in the document' }];
  if (nodes.length === 0) return [{ check: 'cutoff', detail: 'the target has no nodes' }];
  const slackX = size.width * CUTOFF_TOLERANCE;
  const slackY = size.height * CUTOFF_TOLERANCE;
  return nodes
    .filter(
      ({ box }) =>
        box.x < -slackX ||
        box.y < -slackY ||
        box.x + box.width > size.width + slackX ||
        box.y + box.height > size.height + slackY
    )
    .map(({ label, box }) => ({
      check: 'cutoff' as const,
      detail: `node "${label}" ${boxText(box)} leaves ${size.width}x${size.height} (tolerance ${percent(CUTOFF_TOLERANCE)})`
    }));
}

/** One line of the measured-offsets table. */
export function describeTargetView(box: Box, size: WindowSize): string {
  const offset = centreOffset(box, size);
  return `centre x=${percent(offset.x)} y=${percent(offset.y)} fill design=${percent(designAreaFill(box, size))} window=${percent(windowFill(box, size))} ${boxText(box)}`;
}

export interface NodeStyle {
  /** Computed fill of the node's first shape (rect, path, polygon, circle or ellipse). */
  readonly shapeFill: string | null;
  /** Computed text colour of the node's label (`.nodeLabel`, else its first text). */
  readonly labelColor: string | null;
  readonly labelSize: { readonly width: number; readonly height: number } | null;
}

/** Styles of the root diagram's own flowchart nodes (not those of nested child diagrams), in document order. */
export async function rootNodeStyles(page: Page): Promise<NodeStyle[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('#camera > svg .node'))
      .filter((node) => !node.closest('.child-diagram'))
      .map((node) => {
        const shape = node.querySelector('rect, path, polygon, circle, ellipse');
        const label = node.querySelector('.nodeLabel') ?? node.querySelector('text');
        const rect = label?.getBoundingClientRect();
        return {
          shapeFill: shape ? getComputedStyle(shape).fill : null,
          labelColor: label ? getComputedStyle(label)[label.matches('text') ? 'fill' : 'color'] : null,
          labelSize: rect ? { width: rect.width, height: rect.height } : null
        };
      })
  );
}

/** Screen pixels a hovered node's outline may be drawn at. */
export const MAX_HOVER_OUTLINE_PX = 4;

export interface HoverOutline {
  readonly element: string;
  readonly strokeWidth: string;
  readonly vectorEffect: string;
  /** Scale of the shape's coordinates on screen (its screen CTM). */
  readonly ctmScale: number;
  /** Drawn width in screen pixels: the stroke width, times `ctmScale` unless the stroke does not scale. */
  readonly screenPx: number;
}

/** Every shape the hover outline rule currently applies to, with its drawn outline width. */
export async function hoverOutlines(page: Page): Promise<HoverOutline[]> {
  return page.evaluate(() =>
    Array.from(
      document.querySelectorAll<SVGGraphicsElement>('a:hover > g > rect, a:hover > g > polygon, a:hover > g > circle')
    ).map((shape) => {
      const style = getComputedStyle(shape);
      const ctm = shape.getScreenCTM();
      if (!ctm) throw new Error('Hovered shape has no screen CTM');
      const ctmScale = Math.hypot(ctm.a, ctm.b);
      const strokeWidth = style.strokeWidth;
      const vectorEffect = style.getPropertyValue('vector-effect');
      return {
        element: `${shape.tagName}.${shape.getAttribute('class') ?? ''}`,
        strokeWidth,
        vectorEffect,
        ctmScale,
        screenPx: parseFloat(strokeWidth) * (vectorEffect === 'non-scaling-stroke' ? 1 : ctmScale)
      };
    })
  );
}

/**
 * Child visibility at rest: the target wrapper (the first element with id `targetId`, which
 * `:target` matches) and every wrapper enclosing it are opaque, every other wrapper (a repeated
 * copy of the target too) is transparent. `targetId` null: every wrapper is transparent.
 */
export async function evaluateWrapperVisibility(page: Page, targetId: string | null): Promise<Failure[]> {
  const states = await page.evaluate((id) => {
    const target = id ? document.getElementById(id) : null;
    return Array.from(document.querySelectorAll('g.child-diagram')).map((wrapper) => ({
      name: `${wrapper.parentElement?.id ?? ''} > ${wrapper.id}`,
      opacity: parseFloat(getComputedStyle(wrapper).opacity),
      holdsTarget: target !== null && wrapper.contains(target)
    }));
  }, targetId);
  if (states.length === 0) return [{ check: 'shown', detail: 'no nested child wrappers' }];
  return states
    .filter((state) => state.opacity !== (state.holdsTarget ? 1 : 0))
    .map((state) => ({
      check: 'opacity' as const,
      detail: `${state.name} has opacity ${state.opacity}, expected ${state.holdsTarget ? '1 (holds the target)' : '0 (hidden until targeted)'}`
    }));
}

export interface LinkLabel {
  readonly href: string;
  readonly text: string;
  /** Union of the label's client rects (`.nodeLabel` elements, else `text` elements). */
  readonly box: Box | null;
  /** The label elements and their ancestors whose computed opacity is not 1. */
  readonly translucent: string[];
  /** Computed fill of the node's first shape with a fill; null when its shapes are unfilled. */
  readonly fill: string | null;
  /**
   * Screen points where the hidden child linked from this node would draw over the node's own
   * fill: a 9x9 grid over the child's frame (its backdrop mapped through the wrapper's screen CTM)
   * inset by 3 px (more at root zooms above 1: the stroke grows with them), kept where the point lies in the window and in the fill of the node's shape
   * (`isPointInFill`) and outside every text/foreignObject client rect of the node grown by 3 px.
   */
  readonly probes: readonly { readonly x: number; readonly y: number }[];
}

/**
 * The linking nodes of the active diagram (the root when `activeId` is null, else the first
 * element with id `activeId`), excluding nodes of its nested children, in document order.
 */
export async function linkLabels(page: Page, activeId: string | null): Promise<LinkLabel[]> {
  return page.evaluate((active) => {
    const instance = active ? document.getElementById(active) : document.querySelector('#camera > svg');
    if (!instance) return [];
    const anchors = Array.from(instance.querySelectorAll('a[href^="#diagram-"]')).filter(
      (anchor) => anchor.closest('g.child-diagram, svg') === instance
    );
    const seen = new Map<string, number>();
    return anchors.map((anchor) => {
      const href = anchor.getAttribute('href');
      if (href === null) throw new Error('Anchor has no href');
      const index = seen.get(href) ?? 0;
      seen.set(href, index + 1);
      const htmlLabels = Array.from(anchor.querySelectorAll('.nodeLabel'));
      const labels = htmlLabels.length > 0 ? htmlLabels : Array.from(anchor.querySelectorAll('text'));
      const rects = labels
        .map((label) => label.getBoundingClientRect())
        .filter((rect) => rect.width > 0 && rect.height > 0);
      let box: { x: number; y: number; width: number; height: number } | null = null;
      if (rects.length > 0) {
        const x = Math.min(...rects.map((rect) => rect.left));
        const y = Math.min(...rects.map((rect) => rect.top));
        box = {
          x,
          y,
          width: Math.max(...rects.map((rect) => rect.right)) - x,
          height: Math.max(...rects.map((rect) => rect.bottom)) - y
        };
      }
      const translucent: string[] = [];
      for (const label of labels) {
        for (let current: Element | null = label; current; current = current.parentElement) {
          const opacity = getComputedStyle(current).opacity;
          if (opacity !== '1') {
            const name = `${current.tagName}${current.id ? `#${current.id}` : ''}.${current.getAttribute('class') ?? ''} opacity ${opacity}`;
            if (!translucent.includes(name)) translucent.push(name);
          }
        }
      }
      const shape = Array.from(
        anchor.querySelectorAll<SVGGeometryElement>('rect, path, polygon, circle, ellipse')
      ).find((candidate) => !['none', 'transparent', 'rgba(0, 0, 0, 0)'].includes(getComputedStyle(candidate).fill));
      const fill = shape ? getComputedStyle(shape).fill : null;

      const probes: { x: number; y: number }[] = [];
      const wrapper = Array.from(instance.children).filter(
        (child) => child.id === href.slice(1) && child.matches('g.child-diagram')
      )[index] as SVGGElement | undefined;
      const backdrop = wrapper?.querySelector<SVGRectElement>(':scope > rect.child-diagram-backdrop');
      const wrapperCtm = wrapper?.getScreenCTM();
      const shapeCtm = shape?.getScreenCTM();
      if (shape && backdrop && wrapperCtm && shapeCtm) {
        const topLeft = new DOMPoint(backdrop.x.baseVal.value, backdrop.y.baseVal.value).matrixTransform(wrapperCtm);
        const bottomRight = new DOMPoint(
          backdrop.x.baseVal.value + backdrop.width.baseVal.value,
          backdrop.y.baseVal.value + backdrop.height.baseVal.value
        ).matrixTransform(wrapperCtm);
        // The shape's stroke grows with the camera zoom, and so does its inner half.
        const inset = 3 * Math.max(1, Math.hypot(shapeCtm.a, shapeCtm.b));
        const textRects = Array.from(anchor.querySelectorAll('text, foreignObject')).map((text) =>
          text.getBoundingClientRect()
        );
        const toShape = shapeCtm.inverse();
        const steps = 8;
        for (let row = 0; row <= steps; row++) {
          for (let column = 0; column <= steps; column++) {
            const x = topLeft.x + inset + ((bottomRight.x - topLeft.x - 2 * inset) * column) / steps;
            const y = topLeft.y + inset + ((bottomRight.y - topLeft.y - 2 * inset) * row) / steps;
            if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) continue;
            const onText = textRects.some(
              (rect) =>
                x >= rect.left - inset && x <= rect.right + inset && y >= rect.top - inset && y <= rect.bottom + inset
            );
            if (onText) continue;
            const local = new DOMPoint(x, y).matrixTransform(toShape);
            const point = (document.documentElement as unknown as SVGSVGElement).createSVGPoint();
            point.x = local.x;
            point.y = local.y;
            if (!shape.isPointInFill(point)) continue;
            probes.push({ x, y });
          }
        }
      }
      const text = labels
        .map((label) => label.textContent ?? '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      return { href, text, box, translucent, fill, probes };
    });
  }, activeId);
}

/** Labels visible: each linking node's label has a non-empty box inside the window, and it and its ancestors are opaque. */
export function evaluateLinkLabels(labels: readonly LinkLabel[], size: WindowSize): Failure[] {
  if (labels.length === 0) return [{ check: 'label', detail: 'the active diagram has no linking nodes' }];
  const failures: Failure[] = [];
  for (const label of labels) {
    const name = `node "${label.text}" (${label.href})`;
    if (!label.box || label.box.width <= 0 || label.box.height <= 0) {
      failures.push({ check: 'label', detail: `${name} has an empty label box` });
    } else if (!isInside(label.box, size)) {
      failures.push({
        check: 'label',
        detail: `${name} label ${boxText(label.box)} leaves ${size.width}x${size.height}`
      });
    }
    if (label.translucent.length > 0) {
      failures.push({ check: 'label', detail: `${name} label is not opaque: ${label.translucent.join('; ')}` });
    }
  }
  return failures;
}

export interface Png {
  readonly width: number;
  readonly height: number;
  pixel(x: number, y: number): [number, number, number];
}

/** Decodes an 8-bit, non-interlaced RGB or RGBA PNG (what Chrome screenshots are). */
export function decodePng(buffer: Buffer): Png {
  let offset = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat: Buffer[] = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      const [bitDepth, colourType, , , interlace] = [data[8], data[9], data[10], data[11], data[12]];
      if (bitDepth !== 8 || interlace !== 0 || (colourType !== 2 && colourType !== 6)) {
        throw new Error(`unsupported PNG: bit depth ${bitDepth}, colour type ${colourType}, interlace ${interlace}`);
      }
      channels = colourType === 6 ? 4 : 3;
    } else if (type === 'IDAT') {
      idat.push(data);
    }
    offset += 12 + length;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const pixels = Buffer.alloc(stride * height);
  for (let row = 0; row < height; row++) {
    const filter = raw[row * (stride + 1)];
    const line = raw.subarray(row * (stride + 1) + 1, (row + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const left = i >= channels ? pixels[row * stride + i - channels] : 0;
      const up = row > 0 ? pixels[(row - 1) * stride + i] : 0;
      const upLeft = row > 0 && i >= channels ? pixels[(row - 1) * stride + i - channels] : 0;
      let predictor = 0;
      if (filter === 1) predictor = left;
      else if (filter === 2) predictor = up;
      else if (filter === 3) predictor = (left + up) >> 1;
      else if (filter === 4) {
        const estimate = left + up - upLeft;
        const [distanceLeft, distanceUp, distanceUpLeft] = [left, up, upLeft].map((value) =>
          Math.abs(estimate - value)
        );
        predictor =
          distanceLeft <= distanceUp && distanceLeft <= distanceUpLeft
            ? left
            : distanceUp <= distanceUpLeft
              ? up
              : upLeft;
      }
      pixels[row * stride + i] = (line[i] + predictor) & 0xff;
    }
  }
  return {
    width,
    height,
    pixel: (x, y) => {
      const start = (Math.floor(y) * width + Math.floor(x)) * channels;
      return [pixels[start], pixels[start + 1], pixels[start + 2]];
    }
  };
}

/** Per-channel difference a probed pixel may have from the node's computed fill. */
export const FILL_COLOUR_TOLERANCE = 12;
/** Probe points a filled linking node must keep for its pixel check. */
export const MIN_FILL_PROBES = 3;

/**
 * The node's own fill shows where its hidden child would draw: on a screenshot of the window,
 * every probe point of a filled linking node (see `LinkLabel.probes`; at least MIN_FILL_PROBES)
 * is within FILL_COLOUR_TOLERANCE per channel of the node shape's computed fill. A visible child
 * draws its white backdrop and its own diagram there. Unfilled nodes (a C4 boundary) are skipped.
 */
export function evaluateNodeFill(labels: readonly LinkLabel[], screenshot: Png): Failure[] {
  const failures: Failure[] = [];
  for (const label of labels) {
    if (!label.fill) continue;
    const name = `node "${label.text}" (${label.href})`;
    if (label.probes.length < MIN_FILL_PROBES) {
      failures.push({
        check: 'pixel',
        detail: `${name} keeps ${label.probes.length} probe points (need ${MIN_FILL_PROBES})`
      });
      continue;
    }
    const expected = (label.fill.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map(Number);
    const off = label.probes
      .map((probe) => ({ probe, actual: screenshot.pixel(probe.x, probe.y) }))
      .filter(({ actual }) =>
        actual.some((channel, index) => Math.abs(channel - expected[index]) > FILL_COLOUR_TOLERANCE)
      );
    if (off.length > 0) {
      const { probe, actual } = off[0];
      failures.push({
        check: 'pixel',
        detail: `${name}: ${off.length}/${label.probes.length} probe pixels differ from its fill ${label.fill}, e.g. rgb(${actual.join(', ')}) at ${probe.x.toFixed(1)},${probe.y.toFixed(1)}`
      });
    }
  }
  return failures;
}

export async function screenshotPng(page: Page): Promise<Png> {
  return decodePng(Buffer.from(await page.screenshot({ type: 'png', encoding: 'binary' })));
}

export interface PointerProbe {
  /** The outermost hidden wrapper the probe lies in. */
  readonly wrapperId: string;
  readonly kind: 'backdrop' | 'anchor' | 'node';
  readonly x: number;
  readonly y: number;
  /** Id of the hidden wrapper holding the element hit there, or null. */
  readonly hitInHidden: string | null;
  /** `href` of the anchor holding the element hit there, or null. */
  readonly hitHref: string | null;
}

/**
 * Hit tests (`elementFromPoint`) at points of every outermost hidden wrapper (not the target and
 * not holding it, with no such wrapper above it) that lie in the window: its backdrop's centre and
 * the centres of the client rects of every anchor's first shape and every `.node` inside it at
 * any depth.
 */
export async function pointerProbes(page: Page): Promise<PointerProbe[]> {
  return page.evaluate(() => {
    const isHidden = (element: Element): boolean =>
      element.matches('g.child-diagram') && !element.matches(':target, :has(:target)');
    const hiddenHolder = (element: Element): Element | null => {
      let holder: Element | null = null;
      for (let current: Element | null = element; current; current = current.parentElement) {
        if (isHidden(current)) holder = current;
      }
      return holder;
    };
    const outermost = Array.from(document.querySelectorAll('g.child-diagram')).filter(
      (wrapper) => isHidden(wrapper) && (!wrapper.parentElement || hiddenHolder(wrapper.parentElement) === null)
    );
    const probes: PointerProbe[] = [];
    for (const wrapper of outermost) {
      const points: { kind: PointerProbe['kind']; rect: DOMRect | undefined }[] = [
        {
          kind: 'backdrop',
          rect: wrapper.querySelector(':scope > rect.child-diagram-backdrop')?.getBoundingClientRect()
        },
        ...Array.from(wrapper.querySelectorAll('a')).map((anchor) => ({
          kind: 'anchor' as const,
          rect: anchor.querySelector('rect, path, polygon, circle, ellipse')?.getBoundingClientRect()
        })),
        ...Array.from(wrapper.querySelectorAll('.node')).map((node) => ({
          kind: 'node' as const,
          rect: node.getBoundingClientRect()
        }))
      ];
      for (const { kind, rect } of points) {
        if (!rect || rect.width === 0 || rect.height === 0) continue;
        const x = rect.x + rect.width / 2;
        const y = rect.y + rect.height / 2;
        if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) continue;
        const hit = document.elementFromPoint(x, y);
        probes.push({
          wrapperId: wrapper.id,
          kind,
          x,
          y,
          hitInHidden: hit ? (hiddenHolder(hit)?.id ?? null) : null,
          hitHref: hit?.closest('a')?.getAttribute('href') ?? null
        });
      }
    }
    return probes;
  });
}

/**
 * Hidden children are inert: no probe hits an element inside a hidden wrapper, and the probe at a
 * hidden wrapper's backdrop centre hits the parent node's anchor linking to it.
 */
export function evaluatePointerProbes(probes: readonly PointerProbe[]): Failure[] {
  const failures: Failure[] = [];
  for (const probe of probes) {
    const where = `${probe.kind} of hidden ${probe.wrapperId} at ${probe.x.toFixed(1)},${probe.y.toFixed(1)}`;
    if (probe.hitInHidden) {
      failures.push({
        check: 'pointer',
        detail: `${where} hits an element of hidden ${probe.hitInHidden} (link ${probe.hitHref})`
      });
    }
    if (probe.kind === 'backdrop' && probe.hitHref !== `#${probe.wrapperId}`) {
      failures.push({
        check: 'pointer',
        detail: `${where} hits link ${probe.hitHref}, not the parent node's #${probe.wrapperId}`
      });
    }
  }
  return failures;
}

export interface RevealSample {
  /** Milliseconds since the click event. */
  readonly t: number;
  readonly camera: number;
  /** Computed opacity of the first element with the target id. */
  readonly target: number;
  /** Computed opacities of the wrappers enclosing it, innermost first. */
  readonly ancestors: readonly number[];
}

/** Sampling period and length of `clickAndSample`. */
export const SAMPLE_STEP_MS = 50;
export const SAMPLE_SPAN_MS = 1600;

/**
 * Clicks at `point` with the real mouse and samples, every SAMPLE_STEP_MS for SAMPLE_SPAN_MS from
 * the page's click event, the camera's and the target wrapper's computed opacities (an in-page
 * timer, so the samples do not wait on the test's round trips).
 */
export async function clickAndSample(
  page: Page,
  point: { x: number; y: number },
  targetId: string
): Promise<RevealSample[]> {
  await page.evaluate(
    (id, step, span) => {
      const store = window as unknown as { revealSamples: RevealSample[] };
      store.revealSamples = [];
      document.addEventListener(
        'click',
        () => {
          const clickedAt = performance.now();
          const opacityOf = (element: Element | null) =>
            element ? parseFloat(getComputedStyle(element).opacity) : NaN;
          const sample = () => {
            const target = document.getElementById(id);
            const ancestors: number[] = [];
            for (let current = target?.parentElement ?? null; current; current = current.parentElement) {
              if (current.matches('g.child-diagram')) ancestors.push(opacityOf(current));
            }
            store.revealSamples.push({
              t: performance.now() - clickedAt,
              camera: opacityOf(document.getElementById('camera')),
              target: opacityOf(target),
              ancestors
            });
          };
          sample();
          const timer = setInterval(() => {
            sample();
            if (performance.now() - clickedAt >= span) clearInterval(timer);
          }, step);
        },
        { once: true, capture: true }
      );
    },
    targetId,
    SAMPLE_STEP_MS,
    SAMPLE_SPAN_MS
  );
  await page.mouse.click(point.x, point.y);
  await new Promise((resolve) => setTimeout(resolve, SAMPLE_SPAN_MS + 4 * SAMPLE_STEP_MS));
  return page.evaluate(() => (window as unknown as { revealSamples: RevealSample[] }).revealSamples);
}

/** The sample taken closest to `ms` after the click. */
export function sampleAt(samples: readonly RevealSample[], ms: number): RevealSample | undefined {
  return samples.reduce<RevealSample | undefined>(
    (best, sample) => (!best || Math.abs(sample.t - ms) < Math.abs(best.t - ms) ? sample : best),
    undefined
  );
}

/** The target wrapper must still be this transparent 100 ms after the click: its label is still showing. */
export const EARLY_REVEAL_LIMIT = 0.3;

/**
 * Reveal timing: the camera stays opaque throughout; the target wrapper is below
 * EARLY_REVEAL_LIMIT at the sample closest to 100 ms, never fades back, and it and every wrapper
 * enclosing it are opaque at the first sample from CAMERA_SETTLE_MS on.
 */
export function evaluateReveal(samples: readonly RevealSample[]): Failure[] {
  if (samples.length === 0) return [{ check: 'reveal', detail: 'no samples (the click event did not fire)' }];
  const failures: Failure[] = [];
  const translucentCamera = samples.filter((sample) => sample.camera !== 1);
  if (translucentCamera.length > 0) {
    failures.push({
      check: 'opacity',
      detail: `#camera opacity ${translucentCamera[0].camera} at ${translucentCamera[0].t.toFixed(0)} ms`
    });
  }
  const early = sampleAt(samples, 100);
  if (!early) throw new Error('No reveal sample near 100 ms');
  if (!(early.target < EARLY_REVEAL_LIMIT)) {
    failures.push({
      check: 'reveal',
      detail: `target opacity ${early.target} at ${early.t.toFixed(0)} ms (limit ${EARLY_REVEAL_LIMIT})`
    });
  }
  for (let index = 1; index < samples.length; index++) {
    if (samples[index].target < samples[index - 1].target) {
      failures.push({
        check: 'reveal',
        detail: `target opacity falls from ${samples[index - 1].target} to ${samples[index].target} at ${samples[index].t.toFixed(0)} ms`
      });
      break;
    }
  }
  const settled = samples.find((sample) => sample.t >= CAMERA_SETTLE_MS);
  if (!settled) {
    failures.push({ check: 'reveal', detail: `no sample from ${CAMERA_SETTLE_MS} ms on` });
  } else if (settled.target !== 1 || settled.ancestors.some((opacity) => opacity !== 1)) {
    failures.push({
      check: 'reveal',
      detail: `at ${settled.t.toFixed(0)} ms target opacity ${settled.target}, enclosing wrappers ${settled.ancestors.join(', ') || 'none'}`
    });
  }
  return failures;
}

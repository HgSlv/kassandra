import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Browser, LaunchOptions, Page } from 'puppeteer';
import {
  Bounds,
  CHILD_CAMERA_FIT_PADDING,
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
  const config: LaunchOptions = JSON.parse(fs.readFileSync(path.join(repoRoot, 'puppeteer-config.json'), 'utf8'));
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

/** Centre offset of `box` from the window centre, as a fraction of the window size per axis. */
export function centreOffset(box: Box, size: WindowSize): { x: number; y: number } {
  return {
    x: (box.x + box.width / 2 - size.width / 2) / size.width,
    y: (box.y + box.height / 2 - size.height / 2) / size.height
  };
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

export type Check = 'shown' | 'inside' | 'centre' | 'fit' | 'fill' | 'scroll' | 'nesting' | 'opacity' | 'hash' | 'cutoff';

export interface Failure {
  readonly check: Check;
  readonly detail: string;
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
    const parent = byName.get(link.parentName)!;
    const { frame, translate } = parent.nodes[link.nodeIndex];
    const key = `${parent.targetId} ${byName.get(link.childName)!.targetId}`;
    (frames[key] ??= []).push({ x: translate.x + frame.x, y: translate.y + frame.y, width: frame.width, height: frame.height });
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
      const backdrop = wrapper.querySelector<SVGRectElement>(':scope > rect.child-diagram-backdrop')!;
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
        frame: mapped(wrapper.getScreenCTM()!, {
          x: backdrop.x.baseVal.value,
          y: backdrop.y.baseVal.value,
          width: backdrop.width.baseVal.value,
          height: backdrop.height.baseVal.value
        }),
        nodeFrame: nodeFrame ? mapped(parent.getScreenCTM()!, nodeFrame) : null,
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
      failures.push({ check: 'opacity', detail: `${name} has opacity ${child.opacity} (hidden until targeted since S7)` });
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

/** Screen centre of the drawn shape of the first root-level node linking to `targetId`. */
export async function rootLinkNodeCentre(page: Page, targetId: string): Promise<{ x: number; y: number } | null> {
  return page.evaluate((id) => {
    const root = document.querySelector('#camera > svg');
    const anchor = Array.from(document.querySelectorAll(`a[href="#${id}"]`)).find(
      (candidate) => candidate.closest('g.child-diagram, svg') === root
    );
    const rect = anchor?.querySelector('.label-container, .basic, rect, circle, polygon')?.getBoundingClientRect();
    return rect ? { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 } : null;
  }, targetId);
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
 * design area is the 1200x800 design space scaled by `designScale` (the whole window at 1200x800,
 * letterboxed otherwise): the camera fits targets into it and cannot depend on the window aspect.
 */
export function designAreaFill(box: Box, size: WindowSize): number {
  const scale = designScale(size);
  return Math.max(box.width / (DESIGN_VIEWPORT.width * scale), box.height / (DESIGN_VIEWPORT.height * scale));
}

/** The same along the window itself, reported next to `designAreaFill`. */
export function windowFill(box: Box, size: WindowSize): number {
  return Math.max(box.width / size.width, box.height / size.height);
}

/** Initial view: the root viewport is inside the window, centred within 3% and drawn at its design size times `designScale`. */
export function evaluateRootView(box: Box | null, size: WindowSize, rootAtDesignSize: Box | null): Failure[] {
  if (!box) return [{ check: 'shown', detail: 'no root diagram' }];
  const failures: Failure[] = [];
  if (!isInside(box, size)) failures.push({ check: 'inside', detail: `${boxText(box)} leaves ${size.width}x${size.height}` });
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
  if (!isInside(box, size)) failures.push({ check: 'inside', detail: `${boxText(box)} leaves ${size.width}x${size.height}` });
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
        (group) => ownedByInstance(group) && textOf(group) !== '' && group.querySelector('rect, circle, polygon, ellipse') !== null
      );
    }
    return nodes.map((node) => {
      const graphics = node as unknown as SVGGraphicsElement;
      const local = graphics.getBBox();
      const ctm = graphics.getScreenCTM()!;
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

/**
 * A point of the window over the root-level node that links to `targetId` (the first anchor of
 * the root diagram itself, not of a nested copy), where no nested anchor is on top: the first
 * point of a 40x40 grid whose topmost element lies inside that anchor.
 */
export async function pointOverRootLinkNode(page: Page, targetId: string): Promise<{ x: number; y: number } | null> {
  return page.evaluate((id) => {
    const root = document.querySelector('#camera > svg');
    const anchor = Array.from(document.querySelectorAll(`a[href="#${id}"]`)).find(
      (candidate) => candidate.closest('g.child-diagram, svg') === root
    );
    if (!anchor) return null;
    const steps = 40;
    for (let row = 1; row < steps; row++) {
      for (let column = 1; column < steps; column++) {
        const x = (window.innerWidth * column) / steps;
        const y = (window.innerHeight * row) / steps;
        if (document.elementFromPoint(x, y)?.closest('a') === anchor) return { x, y };
      }
    }
    return null;
  }, targetId);
}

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
      const ctm = shape.getScreenCTM()!;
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

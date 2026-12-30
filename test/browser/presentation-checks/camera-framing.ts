import type { Page } from 'puppeteer';
import { Bounds, CHILD_CAMERA_FIT_PADDING, DESIGN_VIEWPORT, NAV_BAND_HEIGHT } from '../../../src/domain';
import { Failure } from './failure';
import { CompiledPresentation } from './open-presentation';
import { Box, WindowSize, bandBottom, boxText, centreOffset, designScale, isInside, percent } from './screen-box';

/** True when the document cannot be scrolled in either direction. */
export async function isScrollLocked(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    window.scrollTo(10000, 10000);
    const locked = window.scrollX === 0 && window.scrollY === 0;
    window.scrollTo(0, 0);
    return locked;
  });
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
 * CHILD_CAMERA_FIT_PADDING, and no target here hits a zoom clamp.
 */
export const TARGET_FILL = CHILD_CAMERA_FIT_PADDING;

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

/** The bounds the camera frames for `targetId`, in the target diagram's own coordinates. */
export function framedBoundsOf(compiled: CompiledPresentation, targetId: string): Bounds {
  const rule = compiled.plan.cameraRules.find((cameraRule) => cameraRule.targetId === targetId);
  if (!rule) throw new Error(`no camera rule for ${targetId}`);
  return rule.framedBounds;
}

export async function cameraOpacity(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const camera = document.getElementById('camera');
    return camera ? getComputedStyle(camera).opacity : null;
  });
}

/**
 * Fraction of the design area the box spans along its limiting dimension: the larger of its
 * width over the design area's on-screen width and its height over the on-screen height. The
 * design area is the 1200x800 design space without the nav band, scaled by `designScale`
 * (the whole window below the band at 1200x800, letterboxed otherwise): the camera fits targets
 * into it and cannot depend on the window aspect.
 */
export function designAreaFill(box: Box, size: WindowSize): number {
  const scale = designScale(size);
  return Math.max(
    box.width / (DESIGN_VIEWPORT.width * scale),
    box.height / ((DESIGN_VIEWPORT.height - NAV_BAND_HEIGHT) * scale)
  );
}

/** Fraction of the window the box spans along its limiting dimension, reported next to `designAreaFill`. */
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
      detail: `${boxText(box)} starts above the nav band (${bandBottom(size).toFixed(1)})`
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
      detail: `${boxText(box)} starts above the nav band (${bandBottom(size).toFixed(1)})`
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

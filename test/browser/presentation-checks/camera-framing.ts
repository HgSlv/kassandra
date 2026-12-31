import type { Page } from '../../../src/adapters';
import { Bounds, CameraViews, CHILD_CAMERA_FIT_PADDING, MAX_PORTRAIT_ZOOM } from '../../../src/domain';
import { Failure } from './failure';
import { RecordedBuild } from '../../record-build';
import {
  Box,
  EDGE_TOLERANCE_PX,
  ViewKind,
  WindowSize,
  boxText,
  centreOffset,
  designScale,
  fitAreaOnScreen,
  isInside,
  percent,
  usesPortraitCamera
} from './screen-box';

export async function isScrollLocked(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    window.scrollTo(10000, 10000);
    const locked = window.scrollX === 0 && window.scrollY === 0;
    window.scrollTo(0, 0);
    return locked;
  });
}

/** The transition lasts 1 s. */
export const CAMERA_SETTLE_MS = 1500;

const ROOT_CENTRE_TOLERANCE = 0.03;

const TARGET_CENTRE_TOLERANCE = 0.05;

const FIT_TOLERANCE = 0.02;

/** Holds because no target here hits a zoom limit, except in a portrait window. */
const TARGET_FILL = CHILD_CAMERA_FIT_PADDING;

export async function evaluateTargetSurroundings(page: Page): Promise<Failure[]> {
  const found = await page.evaluate(() => {
    const target = document.querySelector(':target');
    const outside: string[] = [];
    const paintedBoxes: { left: number; top: number; right: number; bottom: number }[] = [];
    const unpainted = 'defs, marker, clipPath, symbol, style, title, desc, mask';
    for (const element of document.querySelectorAll(
      '#camera path, #camera rect, #camera circle, #camera ellipse, #camera polygon, #camera polyline, #camera line, #camera text, #camera image, #camera foreignObject'
    )) {
      if (element.closest(unpainted) || element.matches('.child-diagram-cover, .child-diagram-backdrop')) continue;
      if (getComputedStyle(element).visibility !== 'visible') continue;
      let opacity = 1;
      for (let node: Element | null = element; node; node = node.parentElement) {
        opacity *= Number(getComputedStyle(node).opacity);
      }
      if (opacity < 0.5) continue;
      const box = element.getBoundingClientRect();
      if (box.width === 0 && box.height === 0) continue;
      paintedBoxes.push(box);
      if (target && !target.contains(element))
        outside.push(`${element.tagName}.${element.getAttribute('class') ?? ''}`);
    }
    const pill = Array.from(document.querySelectorAll('.nav-title'))
      .filter(
        (title) => Number(getComputedStyle(title).opacity) > 0.5 && getComputedStyle(title).visibility === 'visible'
      )
      .map((title) => title.querySelector('rect')?.getBoundingClientRect())[0];
    const touched = pill
      ? paintedBoxes.filter(
          (box) => box.left < pill.right && box.right > pill.left && box.top < pill.bottom && box.bottom > pill.top
        ).length
      : 0;
    const isPillCutOff =
      pill !== undefined &&
      (pill.left < 0 || pill.top < 0 || pill.right > window.innerWidth || pill.bottom > window.innerHeight);
    return { outside, touched, isPillCutOff };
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
  if (found.isPillCutOff) failures.push({ check: 'chrome', detail: 'the pill leaves the window' });
  return failures;
}

export function framedBoundsOf({ plan }: RecordedBuild, targetId: string): Bounds {
  const rule = plan.cameraRules.find((cameraRule) => cameraRule.targetId === targetId);
  if (!rule) throw new Error(`no camera rule for ${targetId}`);
  return rule.framedBounds;
}

export async function cameraOpacity(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const camera = document.getElementById('camera');
    return camera ? getComputedStyle(camera).opacity : null;
  });
}

/** Along the limiting dimension. */
function targetAreaFill(box: Box, size: WindowSize): number {
  const area = fitAreaOnScreen(size, 'target');
  return Math.max(box.width / area.width, box.height / area.height);
}

function windowFill(box: Box, size: WindowSize): number {
  return Math.max(box.width / size.width, box.height / size.height);
}

function evaluatePlacement(box: Box, size: WindowSize, kind: ViewKind, centreTolerance: number): Failure[] {
  const failures: Failure[] = [];
  if (!isInside(box, size))
    failures.push({ check: 'inside', detail: `${boxText(box)} leaves ${size.width}x${size.height}` });
  const areaTop = fitAreaOnScreen(size, kind).y;
  if (box.y < areaTop - EDGE_TOLERANCE_PX)
    failures.push({
      check: 'inside',
      detail: `${boxText(box)} starts above the nav band (${areaTop.toFixed(1)})`
    });
  const offset = centreOffset(box, size, kind);
  if (Math.abs(offset.x) > centreTolerance || Math.abs(offset.y) > centreTolerance) {
    failures.push({
      check: 'centre',
      detail: `centre off by x=${percent(offset.x)} y=${percent(offset.y)} (limit ${percent(centreTolerance)}), ${boxText(box)}`
    });
  }
  return failures;
}

export function evaluateRootView(
  box: Box | null,
  size: WindowSize,
  rootAtDesignSize: Box | null,
  rootViews: CameraViews
): Failure[] {
  if (!box) return [{ check: 'shown', detail: 'no root diagram' }];
  const failures = evaluatePlacement(box, size, 'root', ROOT_CENTRE_TOLERANCE);
  if (rootAtDesignSize) {
    const portraitGrowth = usesPortraitCamera(size) ? rootViews.portrait.scale / rootViews.landscape.scale : 1;
    const scale = designScale(size) * portraitGrowth;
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

export function evaluateTargetView(box: Box | null, size: WindowSize, framedBounds: Bounds): Failure[] {
  if (!box) return [{ check: 'shown', detail: 'the target is not in the document' }];
  const failures = evaluatePlacement(box, size, 'target', TARGET_CENTRE_TOLERANCE);
  const fill = targetAreaFill(box, size);
  const zoom = box.width / (framedBounds.width * designScale(size));
  const isAtZoomLimit = usesPortraitCamera(size) && Math.abs(zoom / MAX_PORTRAIT_ZOOM - 1) < FIT_TOLERANCE;
  const isFilled = fill < TARGET_FILL + FIT_TOLERANCE && (isAtZoomLimit || fill > TARGET_FILL - FIT_TOLERANCE);
  if (!isFilled) {
    failures.push({
      check: 'fill',
      detail: `fills ${percent(fill)} of the design area (expected ${percent(TARGET_FILL)} within ${percent(FIT_TOLERANCE)}), ${boxText(box)}`
    });
  }
  return failures;
}

/** A fraction of the window size per axis. */
const CUTOFF_TOLERANCE = 0.01;

export interface DrawnNode {
  readonly label: string;
  readonly box: Box;
}

/** Chosen as the parser chooses a diagram's nodes, leaving out those of nested children. */
export async function targetNodes(page: Page, targetId: string): Promise<DrawnNode[] | null> {
  return page.evaluate((instanceId) => {
    const instance = document.getElementById(instanceId);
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

export function evaluateCutOff(nodes: readonly DrawnNode[] | null, size: WindowSize): Failure[] {
  if (!nodes) return [{ check: 'shown', detail: 'the target is not in the document' }];
  if (nodes.length === 0) return [{ check: 'cutoff', detail: 'the target has no nodes' }];
  const toleranceX = size.width * CUTOFF_TOLERANCE;
  const toleranceY = size.height * CUTOFF_TOLERANCE;
  return nodes
    .filter(
      ({ box }) =>
        box.x < -toleranceX ||
        box.y < -toleranceY ||
        box.x + box.width > size.width + toleranceX ||
        box.y + box.height > size.height + toleranceY
    )
    .map(({ label, box }) => ({
      check: 'cutoff' as const,
      detail: `node "${label}" ${boxText(box)} leaves ${size.width}x${size.height} (tolerance ${percent(CUTOFF_TOLERANCE)})`
    }));
}

export function describeTargetView(box: Box, size: WindowSize): string {
  const offset = centreOffset(box, size, 'target');
  return `centre x=${percent(offset.x)} y=${percent(offset.y)} fill design=${percent(targetAreaFill(box, size))} window=${percent(windowFill(box, size))} ${boxText(box)}`;
}

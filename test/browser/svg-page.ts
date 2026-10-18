import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Browser, LaunchOptions, Page } from 'puppeteer';
import { DESIGN_VIEWPORT } from '../../src/domain';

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

/** Opens `svgPath` as a standalone SVG document (file:// URL) in a window of `size`. */
export async function openSvg(browser: Browser, svgPath: string, size: WindowSize): Promise<Page> {
  const page = await browser.newPage();
  await page.setViewport({ width: size.width, height: size.height });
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
 * the element's screen CTM, which includes the CSS camera transform). The element's own client
 * rect is not used: Chrome reports the unclipped union of all its descendants, including the
 * 20000-unit backdrops of hidden child diagrams.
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

/**
 * Screen box of what is visibly drawn under `rootSelector`: the union of the client rects of its
 * drawing primitives, intersected with `clip` when given. Primitives under an element with
 * computed opacity 0 (hidden child diagrams and overlays), display none or visibility hidden are
 * left out, as are defs, markers, child-diagram backdrops and empty rects.
 */
export async function drawnBox(page: Page, rootSelector: string, clip: Box | null = null): Promise<Box | null> {
  return page.evaluate(
    (selector, clipBox) => {
      const root = document.querySelector(selector);
      if (!root) return null;
      const primitives = root.querySelectorAll(
        'rect, circle, ellipse, polygon, polyline, path, line, text, foreignObject, image'
      );
      let left = Infinity;
      let top = Infinity;
      let right = -Infinity;
      let bottom = -Infinity;
      for (const element of Array.from(primitives)) {
        if (element.closest('defs, marker, .child-diagram-backdrop')) continue;
        let visible = true;
        for (let node: Element | null = element; node && visible; node = node.parentElement) {
          const style = getComputedStyle(node);
          visible = style.opacity !== '0' && style.display !== 'none' && style.visibility !== 'hidden';
        }
        if (!visible) continue;
        const rect = element.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) continue;
        left = Math.min(left, rect.left);
        top = Math.min(top, rect.top);
        right = Math.max(right, rect.right);
        bottom = Math.max(bottom, rect.bottom);
      }
      if (clipBox) {
        left = Math.max(left, clipBox.x);
        top = Math.max(top, clipBox.y);
        right = Math.min(right, clipBox.x + clipBox.width);
        bottom = Math.min(bottom, clipBox.y + clipBox.height);
      }
      if (!(right > left && bottom > top)) return null;
      return { x: left, y: top, width: right - left, height: bottom - top };
    },
    rootSelector,
    clip
  );
}

/**
 * What a diagram target shows. The emitter appends one full-screen overlay per non-root diagram
 * as a direct child of `#master-svg`. When it is opaque the target shows the overlay, and the
 * checked box is its background rect (100% x 100% of the design space; the group's own client
 * rect is the unclipped union of its content). Otherwise,
 * with the camera opaque, it shows the first `#<id>` (the element `:target` matches), and the
 * checked box is that wrapper's visibly drawn content.
 */
export interface ShownTarget {
  readonly shown: 'overlay' | 'wrapper' | 'nothing';
  readonly box: Box | null;
  /** The visibly drawn content of the shown element, clipped to `box` (reported, not checked). */
  readonly drawn: Box | null;
}

export async function shownTarget(page: Page, targetId: string): Promise<ShownTarget> {
  const overlaySelector = `#master-svg > #overlay-${targetId}`;
  // No named helpers inside evaluate: tsx (esbuild keepNames) would reference an undefined __name in the page.
  const shown = await page.evaluate(
    (overlay, id) => {
      const opacities = [document.querySelector(overlay), document.getElementById(id), document.getElementById('camera')].map(
        (element) => (element ? getComputedStyle(element).opacity : null)
      );
      if (opacities[0] === '1') return 'overlay';
      if (opacities[1] === '1' && opacities[2] === '1') return 'wrapper';
      return 'nothing';
    },
    overlaySelector,
    targetId
  );
  if (shown === 'nothing') return { shown, box: null, drawn: null };

  if (shown === 'overlay') {
    const box = await page.evaluate((selector) => {
      const rect = document.querySelector(selector)!.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    }, `${overlaySelector} > rect`);
    return { shown, box, drawn: await drawnBox(page, `${overlaySelector} > svg`, box) };
  }
  const drawn = await drawnBox(page, `#${targetId}`);
  return { shown, box: drawn, drawn };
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

/** The camera transition lasts 1 s and the overlay fade 0.35 s. */
export const CAMERA_SETTLE_MS = 1500;
export const ROOT_CENTRE_TOLERANCE = 0.03;
export const TARGET_CENTRE_TOLERANCE = 0.05;
/** The root's on-screen size must be its 1200x800 size times `designScale`, within this fraction. */
export const FIT_TOLERANCE = 0.02;

export interface ViewMeasurement {
  readonly size: WindowSize;
  /** 'initial' for the view on load, else the diagram target id put in the URL hash. */
  readonly target: string;
  readonly shown: ShownTarget['shown'] | 'root';
  /** The checked box: `rootBox` for the initial view, else `ShownTarget.box`. */
  readonly box: Box | null;
  /** For targets: the drawn content inside the shown element (reported, not checked). */
  readonly drawn: Box | null;
  readonly scrollLocked: boolean;
}

export type Check = 'shown' | 'inside' | 'centre' | 'fit' | 'scroll';

export interface Failure {
  readonly check: Check;
  readonly detail: string;
}

const percent = (fraction: number): string => `${(fraction * 100).toFixed(2)}%`;

/** Loads the SVG, optionally targets a diagram, waits out the camera transition and measures the view. */
export async function measureView(
  browser: Browser,
  svgPath: string,
  size: WindowSize,
  target: string,
  screenshotPath?: string
): Promise<ViewMeasurement> {
  const page = await openSvg(browser, svgPath, size);
  try {
    let measurement: ViewMeasurement;
    if (target === 'initial') {
      measurement = {
        size,
        target,
        shown: 'root',
        box: await rootBox(page),
        drawn: null,
        scrollLocked: await isScrollLocked(page)
      };
    } else {
      await page.evaluate((hash) => {
        location.hash = hash;
      }, target);
      await new Promise((resolve) => setTimeout(resolve, CAMERA_SETTLE_MS));
      const shown = await shownTarget(page, target);
      measurement = { size, target, ...shown, scrollLocked: await isScrollLocked(page) };
    }
    if (screenshotPath) await page.screenshot({ path: screenshotPath });
    return measurement;
  } finally {
    await page.close();
  }
}


/**
 * Checks a view: the box is inside the window and centred in it, the page does not scroll, and,
 * for the initial view, the root is drawn at its 1200x800 size scaled by `designScale` (`rootAtDesignSize`
 * is the root box measured in a 1200x800 window).
 */
export function evaluateView(view: ViewMeasurement, rootAtDesignSize: Box | null): Failure[] {
  const failures: Failure[] = [];
  if (!view.scrollLocked) failures.push({ check: 'scroll', detail: 'the document scrolls' });
  if (!view.box) {
    failures.push({ check: 'shown', detail: `nothing is shown (${view.shown})` });
    return failures;
  }
  const { box, size } = view;
  const boxText = `box x=${box.x.toFixed(1)} y=${box.y.toFixed(1)} w=${box.width.toFixed(1)} h=${box.height.toFixed(1)}`;
  if (!isInside(box, size)) failures.push({ check: 'inside', detail: `${boxText} leaves ${size.width}x${size.height}` });

  const tolerance = view.target === 'initial' ? ROOT_CENTRE_TOLERANCE : TARGET_CENTRE_TOLERANCE;
  const offset = centreOffset(box, size);
  if (Math.abs(offset.x) > tolerance || Math.abs(offset.y) > tolerance) {
    failures.push({
      check: 'centre',
      detail: `centre off by x=${percent(offset.x)} y=${percent(offset.y)} (limit ${percent(tolerance)}), ${boxText}`
    });
  }

  if (view.target === 'initial' && rootAtDesignSize) {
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

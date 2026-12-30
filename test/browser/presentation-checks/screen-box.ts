import type { Page } from 'puppeteer';
import { Bounds, DESIGN_VIEWPORT, NAV_BAND_HEIGHT } from '../../../src/domain';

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

/**
 * Centre offset of `box` from the centre of the fit area (the design space below the nav band,
 * scaled by `designScale` and centred in the window), as a fraction of the window size per axis.
 */
export function centreOffset(box: Box, size: WindowSize): { x: number; y: number } {
  const areaCentreY = size.height / 2 + (NAV_BAND_HEIGHT / 2) * designScale(size);
  return {
    x: (box.x + box.width / 2 - size.width / 2) / size.width,
    y: (box.y + box.height / 2 - areaCentreY) / size.height
  };
}

/** Screen y of the bottom of the nav band: no diagram may start above it. */
export function bandBottom(size: WindowSize): number {
  const scale = designScale(size);
  return (size.height - DESIGN_VIEWPORT.height * scale) / 2 + NAV_BAND_HEIGHT * scale;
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

export const percent = (fraction: number): string => `${(fraction * 100).toFixed(2)}%`;

export const boxText = (box: Box): string =>
  `box x=${box.x.toFixed(1)} y=${box.y.toFixed(1)} w=${box.width.toFixed(1)} h=${box.height.toFixed(1)}`;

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

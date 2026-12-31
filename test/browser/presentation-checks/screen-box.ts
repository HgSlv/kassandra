import type { Page } from '../../../src/adapters';
import {
  Bounds,
  DESIGN_FIT_AREA,
  DESIGN_VIEWPORT,
  PORTRAIT_NAV_BAND_HEIGHT,
  PORTRAIT_VIEWPORT,
  Viewport
} from '../../../src/domain';

export type WindowSize = Viewport;

/** In screen pixels. */
export type Box = Bounds;

/** As `preserveAspectRatio="xMidYMid meet"` scales it. */
export function designScale(size: WindowSize): number {
  return Math.min(size.width / DESIGN_VIEWPORT.width, size.height / DESIGN_VIEWPORT.height);
}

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

export const usesPortraitCamera = ({ width, height }: WindowSize): boolean => width / height <= 0.7;

export type ViewKind = 'root' | 'target';

/** Where the camera fits a view. Only the portrait root view uses the room of the navigation bar, which it doesn't have. */
export function fitArea(size: WindowSize, kind: ViewKind): Box {
  const portraitBand = kind === 'root' ? 0 : PORTRAIT_NAV_BAND_HEIGHT;
  const area = usesPortraitCamera(size)
    ? {
        ...PORTRAIT_VIEWPORT,
        y: PORTRAIT_VIEWPORT.y + portraitBand,
        height: PORTRAIT_VIEWPORT.height - portraitBand
      }
    : DESIGN_FIT_AREA;
  const scale = designScale(size);
  return {
    x: size.width / 2 + (area.x - DESIGN_VIEWPORT.width / 2) * scale,
    y: size.height / 2 + (area.y - DESIGN_VIEWPORT.height / 2) * scale,
    width: area.width * scale,
    height: area.height * scale
  };
}

/** From where the camera centres a view, as a fraction of the window size per axis. */
export function centreOffset(box: Box, size: WindowSize, kind: ViewKind): { x: number; y: number } {
  const area = fitArea(size, kind);
  const expectedY = usesPortraitCamera(size)
    ? Math.max(size.height / 2, area.y + box.height / 2)
    : area.y + area.height / 2;
  return {
    x: (box.x + box.width / 2 - size.width / 2) / size.width,
    y: (box.y + box.height / 2 - expectedY) / size.height
  };
}

/** For rounding. */
export const EDGE_TOLERANCE_PX = 0.5;

export function isInside(box: Box, size: WindowSize): boolean {
  return (
    box.x >= -EDGE_TOLERANCE_PX &&
    box.y >= -EDGE_TOLERANCE_PX &&
    box.x + box.width <= size.width + EDGE_TOLERANCE_PX &&
    box.y + box.height <= size.height + EDGE_TOLERANCE_PX
  );
}

export const percent = (fraction: number): string => `${(fraction * 100).toFixed(2)}%`;

export const boxText = (box: Box): string =>
  `box x=${box.x.toFixed(1)} y=${box.y.toFixed(1)} w=${box.width.toFixed(1)} h=${box.height.toFixed(1)}`;

/** `bounds` is in the coordinates of the first element with the id, which `:target` matches. */
export async function screenBoxIn(page: Page, targetId: string, bounds: Bounds): Promise<Box | null> {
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
    targetId,
    bounds
  );
}

export function overhangPx(outer: Box, inner: Box): number {
  return Math.max(
    0,
    outer.x - inner.x,
    outer.y - inner.y,
    inner.x + inner.width - (outer.x + outer.width),
    inner.y + inner.height - (outer.y + outer.height)
  );
}

import { Bounds } from './bounds';

export type ViewBox = Bounds;

export interface Viewport {
  readonly width: number;
  readonly height: number;
}

/** The design space: the camera fits diagrams into it, and the browser scales it to the real window. */
export const DESIGN_VIEWPORT: Viewport = { width: 1200, height: 800 };

/** The strip along the top of the design space kept clear of diagrams for the navigation bar. */
export const NAV_BAND_HEIGHT = 68;

/** Where the camera fits and centres every view. */
export const DESIGN_FIT_AREA: Bounds = {
  x: 0,
  y: NAV_BAND_HEIGHT,
  width: DESIGN_VIEWPORT.width,
  height: DESIGN_VIEWPORT.height - NAV_BAND_HEIGHT
};

/** The space around the design space that an upright 2:3 window shows. */
export const PORTRAIT_VIEWPORT: Bounds = { x: 0, y: -500, width: DESIGN_VIEWPORT.width, height: 1800 };

/** `NAV_BAND_HEIGHT` at the largest scale the navigation bar has on a phone. */
export const PORTRAIT_NAV_BAND_HEIGHT = 282;

const FALLBACK_SIZE = 1000;

export interface ViewBoxAttributes {
  readonly viewBox: string | undefined;
  readonly width: string | undefined;
  readonly height: string | undefined;
}

export function parseViewBox(attributes: ViewBoxAttributes): ViewBox {
  if (attributes.viewBox) {
    const numbers = attributes.viewBox.split(' ').map(Number);
    if (numbers.length !== 4) return { x: 0, y: 0, width: FALLBACK_SIZE, height: FALLBACK_SIZE };
    const [x, y, width, height] = numbers;
    return { x, y, width, height };
  }
  const width = attributes.width ? parseFloat(attributes.width) : FALLBACK_SIZE;
  const height = attributes.height ? parseFloat(attributes.height) : FALLBACK_SIZE;
  return { x: 0, y: 0, width, height };
}

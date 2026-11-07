import { Bounds } from './bounds';

/** A diagram's own coordinate window, as declared by its SVG viewBox. */
export type ViewBox = Bounds;

export interface Viewport {
  readonly width: number;
  readonly height: number;
}

/**
 * The design space: the camera fits diagrams into this window, and the presentation SVG
 * declares it as its viewBox so the browser scales it uniformly to any real window.
 */
export const DESIGN_VIEWPORT: Viewport = { width: 1200, height: 800 };

/**
 * Height of the strip along the top of the design space that belongs to the navigation chrome (the
 * back button and title pill). Cameras never fit a diagram into it, and the emitter centres the
 * pill in it, so the chrome does not overlap the diagram.
 */
export const CHROME_BAND_HEIGHT = 68;

/** The part of a viewport below the chrome band: where the camera fits and centres every view. */
export function fitArea(viewport: Viewport): Bounds {
  return { x: 0, y: CHROME_BAND_HEIGHT, width: viewport.width, height: viewport.height - CHROME_BAND_HEIGHT };
}

export const DESIGN_FIT_AREA: Bounds = fitArea(DESIGN_VIEWPORT);

export interface ViewBoxAttributes {
  readonly viewBox: string | undefined;
  readonly width: string | undefined;
  readonly height: string | undefined;
}

export function parseViewBox(attributes: ViewBoxAttributes): ViewBox {
  if (attributes.viewBox) {
    const parts = attributes.viewBox.split(' ').map(Number);
    if (parts.length === 4) {
      return { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
    }
    return { x: 0, y: 0, width: 1000, height: 1000 };
  }
  const width = parseFloat(attributes.width || '1000');
  const height = parseFloat(attributes.height || '1000');
  return { x: 0, y: 0, width, height };
}

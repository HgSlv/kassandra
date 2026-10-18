import type { Matrix } from './transform';

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** Plain snapshot of one SVG shape element: lowercase tag name plus raw attribute strings. */
export interface ShapeData {
  readonly tag: string | undefined;
  readonly attributes: Readonly<Record<string, string | undefined>>;
  /**
   * Maps the shape's attribute coordinates into the coordinate system it is read in (its own
   * and its ancestors' transforms, composed); absent when that is the identity.
   */
  readonly transform?: Matrix;
}

export const readNumber = (shape: ShapeData, name: string, defaultValue: string): number =>
  parseFloat(shape.attributes[name] || defaultValue);

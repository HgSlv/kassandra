import type { Matrix } from './transform';

export interface ShapeData {
  /** In lower case. */
  readonly tag: string | undefined;
  readonly attributes: Readonly<Record<string, string | undefined>>;
  /** From the shape's own coordinates to those it is read in; absent when they are the same. */
  readonly transform?: Matrix;
}

export const readNumber = (shape: ShapeData, name: string, defaultValue: string): number =>
  parseFloat(shape.attributes[name] || defaultValue);

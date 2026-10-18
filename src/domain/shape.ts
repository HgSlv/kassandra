export interface Point {
  readonly x: number;
  readonly y: number;
}

/** Plain snapshot of one SVG shape element: lowercase tag name plus raw attribute strings. */
export interface ShapeData {
  readonly tag: string | undefined;
  readonly attributes: Readonly<Record<string, string | undefined>>;
}

export const readNumber = (shape: ShapeData, name: string, defaultValue: string): number =>
  parseFloat(shape.attributes[name] || defaultValue);

export function parseTranslate(transform: string | undefined): Point {
  if (transform) {
    const match = transform.match(/translate\(([^,]+)[,\s]+([^)]+)\)/);
    if (match) {
      return { x: parseFloat(match[1]), y: parseFloat(match[2]) };
    }
  }
  return { x: 0, y: 0 };
}

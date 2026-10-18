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

/** Area used to pick the fallback node: polygons and unknown shapes count as 0. */
export function shapeArea(shape: ShapeData | null): number {
  if (!shape) return 0;
  if (shape.tag === 'rect') {
    return readNumber(shape, 'width', '0') * readNumber(shape, 'height', '0');
  }
  if (shape.tag === 'circle') {
    const r = readNumber(shape, 'r', '0');
    return Math.PI * r * r;
  }
  if (shape.tag === 'ellipse') {
    const rx = readNumber(shape, 'rx', '0');
    const ry = readNumber(shape, 'ry', '0');
    return Math.PI * rx * ry;
  }
  return 0;
}

export function parseTranslate(transform: string | undefined): Point {
  if (transform) {
    const match = transform.match(/translate\(([^,]+)[,\s]+([^)]+)\)/);
    if (match) {
      return { x: parseFloat(match[1]), y: parseFloat(match[2]) };
    }
  }
  return { x: 0, y: 0 };
}

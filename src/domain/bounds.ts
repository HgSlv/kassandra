import { readNumber, ShapeData } from './shape';
import { applyMatrix, Matrix } from './transform';

export interface Bounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * How a shape's attributes are read. Two callers historically read shapes with
 * different defaults and polygon parsing; both rule sets are kept so output stays identical.
 */
export interface ShapeReadingRules {
  readonly rectWidthDefault: string;
  readonly rectHeightDefault: string;
  readonly circleRadiusDefault: string;
  readonly readsEllipse: boolean;
  readonly parsePolygonToken: (token: string) => number;
  readonly polygonNeedsFiniteExtent: boolean;
}

/** Used for content bounds and focus bounds. */
export const STRICT_SHAPE_RULES: ShapeReadingRules = {
  rectWidthDefault: '0',
  rectHeightDefault: '0',
  circleRadiusDefault: '0',
  readsEllipse: true,
  parsePolygonToken: Number,
  polygonNeedsFiniteExtent: true
};

/** Used for the frame of a linked node, which a child diagram is fitted into. */
export const NODE_FRAME_SHAPE_RULES: ShapeReadingRules = {
  rectWidthDefault: '100',
  rectHeightDefault: '50',
  circleRadiusDefault: '50',
  readsEllipse: false,
  parsePolygonToken: parseFloat,
  polygonNeedsFiniteExtent: false
};

export const DEFAULT_NODE_FRAME: Bounds = { x: -50, y: -25, width: 100, height: 50 };

function polygonBounds(points: string | undefined, rules: ShapeReadingRules): Bounds | null {
  if (!points) return null;
  const coords = points
    .split(/[\s,]+/)
    .map(rules.parsePolygonToken)
    .filter((n: number) => !isNaN(n));
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let index = 0; index < coords.length; index += 2) {
    minX = Math.min(minX, coords[index]);
    maxX = Math.max(maxX, coords[index]);
    minY = Math.min(minY, coords[index + 1]);
    maxY = Math.max(maxY, coords[index + 1]);
  }
  const hasExtent = rules.polygonNeedsFiniteExtent
    ? Number.isFinite(minX) && Number.isFinite(minY) && Number.isFinite(maxX) && Number.isFinite(maxY)
    : minX !== Infinity;
  if (!hasExtent) return null;
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function fromShapeAttributes(shape: ShapeData, rules: ShapeReadingRules): Bounds | null {
  if (shape.tag === 'rect') {
    return {
      x: readNumber(shape, 'x', '0'),
      y: readNumber(shape, 'y', '0'),
      width: readNumber(shape, 'width', rules.rectWidthDefault),
      height: readNumber(shape, 'height', rules.rectHeightDefault)
    };
  }

  if (shape.tag === 'circle') {
    const r = readNumber(shape, 'r', rules.circleRadiusDefault);
    const cx = readNumber(shape, 'cx', '0');
    const cy = readNumber(shape, 'cy', '0');
    return { x: cx - r, y: cy - r, width: r * 2, height: r * 2 };
  }

  if (shape.tag === 'ellipse' && rules.readsEllipse) {
    const rx = readNumber(shape, 'rx', '0');
    const ry = readNumber(shape, 'ry', '0');
    const cx = readNumber(shape, 'cx', '0');
    const cy = readNumber(shape, 'cy', '0');
    return { x: cx - rx, y: cy - ry, width: rx * 2, height: ry * 2 };
  }

  if (shape.tag === 'polygon') {
    return polygonBounds(shape.attributes.points, rules);
  }

  return null;
}

/** Box of the shape in the coordinate system it is read in: its attribute box mapped by `shape.transform`. */
function fromShape(shape: ShapeData, rules: ShapeReadingRules = STRICT_SHAPE_RULES): Bounds | null {
  const box = fromShapeAttributes(shape, rules);
  return box && shape.transform ? transformed(box, shape.transform) : box;
}

/** Smallest box enclosing `box` mapped by `matrix`; exact (no corner round trip) for axis-aligned matrices. */
function transformed({ x, y, width, height }: Bounds, matrix: Matrix): Bounds {
  if (matrix.b === 0 && matrix.c === 0) {
    const mappedX = matrix.a * x + matrix.e;
    const mappedY = matrix.d * y + matrix.f;
    const mappedWidth = matrix.a * width;
    const mappedHeight = matrix.d * height;
    return {
      x: mappedWidth < 0 ? mappedX + mappedWidth : mappedX,
      y: mappedHeight < 0 ? mappedY + mappedHeight : mappedY,
      width: Math.abs(mappedWidth),
      height: Math.abs(mappedHeight)
    };
  }
  const corners = [
    { x, y },
    { x: x + width, y },
    { x, y: y + height },
    { x: x + width, y: y + height }
  ].map((corner) => applyMatrix(matrix, corner));
  const xs = corners.map((corner) => corner.x);
  const ys = corners.map((corner) => corner.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return { x: minX, y: minY, width: Math.max(...xs) - minX, height: Math.max(...ys) - minY };
}

/** Smallest box enclosing every finite input box, or null when there is none. */
function enclosing(boxes: Iterable<Bounds>): Bounds | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const { x, y, width, height } of boxes) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(width) || !Number.isFinite(height)) continue;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + width);
    maxY = Math.max(maxY, y + height);
  }

  if (minX === Infinity || minY === Infinity || maxX === -Infinity || maxY === -Infinity) {
    return null;
  }

  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function union(first: Bounds, second: Bounds): Bounds | null {
  return enclosing([first, second]);
}

/** Bounds of the content shapes, or the fallback when none is finite. */
function ofContent(shapes: readonly ShapeData[], fallback: Bounds): Bounds {
  const boxes: Bounds[] = [];
  for (const shape of shapes) {
    const box = fromShape(shape);
    if (box) boxes.push(box);
  }
  return enclosing(boxes) ?? fallback;
}

/** Frame of a linked node: its main shape, else a box around its foreignObject label, else a default. */
function ofNodeFrame(frameShape: ShapeData | null, foreignObject: ShapeData | null): Bounds {
  const frame = (frameShape && fromShape(frameShape, NODE_FRAME_SHAPE_RULES)) ?? DEFAULT_NODE_FRAME;
  if (frame.x === DEFAULT_NODE_FRAME.x && frame.y === DEFAULT_NODE_FRAME.y && foreignObject) {
    const labelWidth = readNumber(foreignObject, 'width', '0');
    const labelHeight = readNumber(foreignObject, 'height', '0');
    if (labelWidth > 0 && labelHeight > 0) {
      const width = labelWidth + 40;
      const height = labelHeight + 30;
      return { x: -width / 2, y: -height / 2, width, height };
    }
  }
  return frame;
}

const area = (box: Bounds): number => box.width * box.height;

export const Bounds = { fromShape, transformed, enclosing, union, ofContent, ofNodeFrame, area };

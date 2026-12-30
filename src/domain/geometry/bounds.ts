import { readNumber, ShapeData } from './shape';
import { applyMatrix, Matrix } from './transform';

export interface Bounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Content shapes and node frames have always been read differently; merging the rules would change the output. */
export interface ShapeReadingRules {
  readonly rectWidthDefault: string;
  readonly rectHeightDefault: string;
  readonly circleRadiusDefault: string;
  readonly readsEllipse: boolean;
  readonly parsePolygonToken: (token: string) => number;
  readonly polygonNeedsFiniteExtent: boolean;
}

const CONTENT_SHAPE_RULES: ShapeReadingRules = {
  rectWidthDefault: '0',
  rectHeightDefault: '0',
  circleRadiusDefault: '0',
  readsEllipse: true,
  parsePolygonToken: Number,
  polygonNeedsFiniteExtent: true
};

export const NODE_FRAME_SHAPE_RULES: ShapeReadingRules = {
  rectWidthDefault: '100',
  rectHeightDefault: '50',
  circleRadiusDefault: '50',
  readsEllipse: false,
  parsePolygonToken: parseFloat,
  polygonNeedsFiniteExtent: false
};

const DEFAULT_NODE_FRAME: Bounds = { x: -50, y: -25, width: 100, height: 50 };
const NODE_LABEL_PADDING = { width: 40, height: 30 };

function polygonBounds(points: string | undefined, rules: ShapeReadingRules): Bounds | null {
  if (!points) return null;
  const coords = points
    .split(/[\s,]+/)
    .map(rules.parsePolygonToken)
    .filter((coordinate) => !isNaN(coordinate));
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

function ellipseBounds(shape: ShapeData, radiusX: number, radiusY: number): Bounds {
  const centreX = readNumber(shape, 'cx', '0');
  const centreY = readNumber(shape, 'cy', '0');
  return { x: centreX - radiusX, y: centreY - radiusY, width: radiusX * 2, height: radiusY * 2 };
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
    const radius = readNumber(shape, 'r', rules.circleRadiusDefault);
    return ellipseBounds(shape, radius, radius);
  }

  if (shape.tag === 'ellipse' && rules.readsEllipse) {
    return ellipseBounds(shape, readNumber(shape, 'rx', '0'), readNumber(shape, 'ry', '0'));
  }

  if (shape.tag === 'polygon') {
    return polygonBounds(shape.attributes.points, rules);
  }

  return null;
}

function fromShape(shape: ShapeData, rules: ShapeReadingRules = CONTENT_SHAPE_RULES): Bounds | null {
  const box = fromShapeAttributes(shape, rules);
  return box && shape.transform ? transformed(box, shape.transform) : box;
}

function transformed({ x, y, width, height }: Bounds, matrix: Matrix): Bounds {
  const isAxisAligned = matrix.b === 0 && matrix.c === 0;
  if (isAxisAligned) {
    // Mapping the corners instead would add rounding errors.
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

const hasFiniteExtent = ({ x, y, width, height }: Bounds): boolean => [x, y, width, height].every(Number.isFinite);

function enclosing(boxes: Iterable<Bounds>): Bounds | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const box of boxes) {
    if (!hasFiniteExtent(box)) continue;
    const { x, y, width, height } = box;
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

function ofContent(shapes: readonly ShapeData[], fallback: Bounds): Bounds {
  const boxes: Bounds[] = [];
  for (const shape of shapes) {
    const box = fromShape(shape);
    if (box) boxes.push(box);
  }
  return enclosing(boxes) ?? fallback;
}

function aroundLabel(foreignObject: ShapeData): Bounds | null {
  const labelWidth = readNumber(foreignObject, 'width', '0');
  const labelHeight = readNumber(foreignObject, 'height', '0');
  if (!(labelWidth > 0 && labelHeight > 0)) return null;
  const width = labelWidth + NODE_LABEL_PADDING.width;
  const height = labelHeight + NODE_LABEL_PADDING.height;
  return { x: -width / 2, y: -height / 2, width, height };
}

function ofNodeFrame(frameShape: ShapeData | null, foreignObject: ShapeData | null): Bounds {
  const frame = (frameShape && fromShape(frameShape, NODE_FRAME_SHAPE_RULES)) ?? DEFAULT_NODE_FRAME;
  const isAtDefaultPosition = frame.x === DEFAULT_NODE_FRAME.x && frame.y === DEFAULT_NODE_FRAME.y;
  return (isAtDefaultPosition && foreignObject && aroundLabel(foreignObject)) || frame;
}

export const Bounds = { fromShape, transformed, enclosing, ofContent, ofNodeFrame };

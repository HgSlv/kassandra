import { Bounds } from './bounds';
import { Point, readNumber, ShapeData } from './shape';

export function extractPathCoordinates(d: string): Point[] {
  const values = d.match(/-?\d*\.?\d+/g)?.map(Number) ?? [];
  const coordinates: Point[] = [];

  for (let index = 0; index + 1 < values.length; index += 2) {
    const x = values[index];
    const y = values[index + 1];
    if (Number.isFinite(x) && Number.isFinite(y)) {
      coordinates.push({ x, y });
    }
  }

  return coordinates;
}

function connectorCoordinates(connector: ShapeData): Point[] {
  if (connector.tag === 'line') {
    return [
      { x: readNumber(connector, 'x1', '0'), y: readNumber(connector, 'y1', '0') },
      { x: readNumber(connector, 'x2', '0'), y: readNumber(connector, 'y2', '0') }
    ];
  }
  if (connector.tag === 'path') {
    return extractPathCoordinates(connector.attributes.d || '');
  }
  return [];
}

/** Whether every point of a line or path lies within the padded bounds. */
export function isConnectorWithinBounds(connector: ShapeData, bounds: Bounds, padding = 12): boolean {
  const minX = bounds.x - padding;
  const minY = bounds.y - padding;
  const maxX = bounds.x + bounds.width + padding;
  const maxY = bounds.y + bounds.height + padding;

  const coordinates = connectorCoordinates(connector);
  if (coordinates.length === 0) {
    return false;
  }

  return coordinates.every(({ x, y }) => x >= minX && x <= maxX && y >= minY && y <= maxY);
}

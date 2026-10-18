import { Bounds } from './bounds';
import { Point, ShapeData } from './shape';
import { linearPart, Matrix } from './transform';
import { ViewBox } from './viewport';

/** A node that may link to a child diagram; `index` is its position in the diagram's node list. */
export interface DiagramNode {
  readonly index: number;
  readonly labels: readonly string[];
  /** The node's frame in diagram units, relative to `translate`. */
  readonly frame: Bounds;
  /** Where the node's own origin lies in the diagram's coordinate system. */
  readonly translate: Point;
}

/** The node's frame in the diagram's coordinate system. */
export const nodeBounds = ({ frame, translate }: DiagramNode): Bounds => ({
  x: translate.x + frame.x,
  y: translate.y + frame.y,
  width: frame.width,
  height: frame.height
});

/** A group with a measurable shape; one labelled with the diagram's own name is where the camera focuses. */
export interface DiagramGroup {
  readonly bounds: Bounds;
  readonly labels: readonly string[];
}

export interface Diagram {
  readonly name: string;
  readonly targetId: string;
  readonly viewBox: ViewBox;
  readonly contentBounds: Bounds;
  readonly nodes: readonly DiagramNode[];
  readonly groups: readonly DiagramGroup[];
}

export interface NodeSnapshot {
  readonly labelTexts: readonly string[];
  /** First of `.label-container, .basic, rect, circle, polygon`, read in the node's own coordinates. */
  readonly frameShape: ShapeData | null;
  readonly foreignObject: ShapeData | null;
  /** Maps the node's own coordinates into the diagram's (its own and its ancestors' transforms). */
  readonly transform: Matrix;
}

export interface GroupSnapshot {
  /** First of `.label-container, .basic, rect, circle, polygon, ellipse`. */
  readonly shape: ShapeData;
  readonly labelTexts: readonly string[];
}

/** Plain data extracted from a rendered diagram, before any domain interpretation. */
export interface DiagramSnapshot {
  readonly name: string;
  readonly viewBox: ViewBox;
  /** Every drawn rect, circle, ellipse and polygon, read in the diagram's coordinates. */
  readonly contentShapes: readonly ShapeData[];
  readonly nodes: readonly NodeSnapshot[];
  /** Every group that contains a shape (read in the diagram's coordinates), in document order. */
  readonly groups: readonly GroupSnapshot[];
}

export const toDiagramTargetId = (name: string): string => {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `diagram-${slug || 'root'}`;
};

/** Distinct, whitespace-collapsed label texts, ignoring empty ones and `<<stereotype>>` markers. */
export function toLabelCandidates(texts: readonly string[]): string[] {
  const candidates = texts
    .map((value) => value.trim())
    .map((value) => value.replace(/\s+/g, ' ').trim())
    .filter((value) => value.length > 0)
    .filter((value) => !/^<<.*>>$/.test(value));
  return Array.from(new Set(candidates));
}

export function createDiagram(snapshot: DiagramSnapshot): Diagram {
  const nodes = snapshot.nodes.map((node, index): DiagramNode => ({
    index,
    labels: toLabelCandidates(node.labelTexts),
    frame: Bounds.transformed(Bounds.ofNodeFrame(node.frameShape, node.foreignObject), linearPart(node.transform)),
    translate: { x: node.transform.e, y: node.transform.f }
  }));

  const groups: DiagramGroup[] = [];
  for (const group of snapshot.groups) {
    const bounds = Bounds.fromShape(group.shape);
    if (!bounds || bounds.width <= 0 || bounds.height <= 0) continue;
    groups.push({ bounds, labels: toLabelCandidates(group.labelTexts) });
  }

  return {
    name: snapshot.name,
    targetId: toDiagramTargetId(snapshot.name),
    viewBox: snapshot.viewBox,
    contentBounds: Bounds.ofContent(snapshot.contentShapes, snapshot.viewBox),
    nodes,
    groups
  };
}

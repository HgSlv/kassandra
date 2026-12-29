import { Bounds } from './geometry/bounds';
import { ShapeData } from './geometry/shape';
import { linearPart, Matrix, Point } from './geometry/transform';
import { ViewBox } from './geometry/viewport';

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

export interface Diagram {
  readonly name: string;
  readonly targetId: string;
  readonly viewBox: ViewBox;
  readonly contentBounds: Bounds;
  readonly nodes: readonly DiagramNode[];
}

export interface NodeSnapshot {
  readonly labelTexts: readonly string[];
  /** First of `.label-container, .basic, rect, circle, polygon`, read in the node's own coordinates. */
  readonly frameShape: ShapeData | null;
  readonly foreignObject: ShapeData | null;
  /** Maps the node's own coordinates into the diagram's (its own and its ancestors' transforms). */
  readonly transform: Matrix;
}

/** Plain data extracted from a rendered diagram, before any domain interpretation. */
export interface DiagramSnapshot {
  readonly name: string;
  readonly targetId: string;
  readonly viewBox: ViewBox;
  /** Every drawn rect, circle, ellipse and polygon, read in the diagram's coordinates. */
  readonly contentShapes: readonly ShapeData[];
  readonly nodes: readonly NodeSnapshot[];
}

/** The diagrams by name, in the order given. */
export const diagramCatalog = (diagrams: readonly Diagram[]): Map<string, Diagram> =>
  new Map(diagrams.map((diagram) => [diagram.name, diagram]));

export const diagramNames = (diagrams: readonly Diagram[]): string[] => diagrams.map((diagram) => diagram.name);

export const toDiagramTargetId = (name: string): string => {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `diagram-${slug || 'root'}`;
};

/**
 * One unique target id per name, in the order given. The first holder of a slug keeps it; later
 * names whose slug is taken (`foo-bar` and `foo_bar`, or names with no ASCII letters) get `-2`, `-3`
 * and so on until the id is unused, including by a name whose own slug ends that way.
 */
export function assignTargetIds(names: readonly string[]): Map<string, string> {
  const used = new Set<string>();
  const ids = new Map<string, string>();
  for (const name of names) {
    const slug = toDiagramTargetId(name);
    let id = slug;
    for (let suffix = 2; used.has(id); suffix += 1) id = `${slug}-${suffix}`;
    used.add(id);
    ids.set(name, id);
  }
  return ids;
}

/** Distinct, whitespace-collapsed label texts, ignoring empty ones and `<<stereotype>>` markers. */
function toLabelCandidates(texts: readonly string[]): string[] {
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

  return {
    name: snapshot.name,
    targetId: snapshot.targetId,
    viewBox: snapshot.viewBox,
    contentBounds: Bounds.ofContent(snapshot.contentShapes, snapshot.viewBox),
    nodes
  };
}

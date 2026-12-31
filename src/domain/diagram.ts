import { Bounds } from './geometry/bounds';
import { ShapeData } from './geometry/shape';
import { Matrix, Point, withoutTranslation } from './geometry/transform';
import { ViewBox } from './geometry/viewport';

export interface DiagramNode {
  /** The position in the diagram's node list. */
  readonly index: number;
  readonly labels: readonly string[];
  /** Relative to `translate`. */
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
  /** In the node's own coordinates. */
  readonly frameShape: ShapeData | null;
  readonly foreignObject: ShapeData | null;
  readonly nodeToDiagram: Matrix;
}

/** Plain data extracted from a rendered diagram, before any domain interpretation. */
export interface DiagramSnapshot {
  readonly name: string;
  readonly targetId: string;
  readonly viewBox: ViewBox;
  /** In the diagram's coordinates. */
  readonly contentShapes: readonly ShapeData[];
  readonly nodes: readonly NodeSnapshot[];
}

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

export function firstFreeName(name: string, isTaken: (candidate: string) => boolean): string {
  let candidate = name;
  for (let suffix = 2; isTaken(candidate); suffix += 1) candidate = `${name}-${suffix}`;
  return candidate;
}

/** Different names can share a slug: `foo-bar` and `foo_bar`, or any two without ASCII letters. The first keeps it. */
export function assignTargetIds(names: readonly string[]): Map<string, string> {
  const usedIds = new Set<string>();
  const idByName = new Map<string, string>();
  for (const name of names) {
    const targetId = firstFreeName(toDiagramTargetId(name), (id) => usedIds.has(id));
    usedIds.add(targetId);
    idByName.set(name, targetId);
  }
  return idByName;
}

const collapseWhitespace = (text: string): string => text.replace(/\s+/g, ' ').trim();
const isStereotypeMarker = (text: string): boolean => /^<<.*>>$/.test(text);

function distinctLabels(texts: readonly string[]): string[] {
  const labels = texts.map(collapseWhitespace).filter((text) => text.length > 0 && !isStereotypeMarker(text));
  return Array.from(new Set(labels));
}

export function createDiagram(snapshot: DiagramSnapshot): Diagram {
  const nodes = snapshot.nodes.map((node, index): DiagramNode => ({
    index,
    labels: distinctLabels(node.labelTexts),
    frame: Bounds.transformed(
      Bounds.ofNodeFrame(node.frameShape, node.foreignObject),
      withoutTranslation(node.nodeToDiagram)
    ),
    translate: { x: node.nodeToDiagram.e, y: node.nodeToDiagram.f }
  }));

  return {
    name: snapshot.name,
    targetId: snapshot.targetId,
    viewBox: snapshot.viewBox,
    contentBounds: Bounds.ofContent(snapshot.contentShapes, snapshot.viewBox),
    nodes
  };
}

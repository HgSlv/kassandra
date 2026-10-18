import { Bounds } from './bounds';
import { Diagram, DiagramNode } from './diagram';

export const normalizeName = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Decides which child diagram, if any, a node of a parent diagram links to. */
export class LinkResolver {
  constructor(private readonly diagrams: ReadonlyMap<string, Diagram>) {}

  /** Exact name match first, then the first diagram (in catalog order) whose normalized name matches. */
  resolveChildDiagramName(nodeText: string, currentDiagramName: string): string | null {
    if (this.diagrams.has(nodeText) && nodeText !== currentDiagramName) {
      return nodeText;
    }

    const normalizedNodeText = normalizeName(nodeText);
    for (const candidateName of this.diagrams.keys()) {
      if (candidateName === currentDiagramName) continue;
      if (normalizeName(candidateName) === normalizedNodeText) {
        return candidateName;
      }
    }

    return null;
  }

  resolveNodeLabels(labels: readonly string[], currentDiagramName: string): string | null {
    for (const label of labels) {
      const childDiagramName = this.resolveChildDiagramName(label, currentDiagramName);
      if (childDiagramName) return childDiagramName;
    }
    return null;
  }

  /** Whether any node label of the diagram names another diagram. */
  hasLinkableChildren(diagramName: string): boolean {
    const diagram = this.diagrams.get(diagramName);
    if (!diagram) return false;
    return diagram.nodes.some((node) => this.resolveNodeLabels(node.labels, diagramName) !== null);
  }

  /** The node a fallback link attaches to: the first node with the largest area. */
  pickFallbackNode(nodes: readonly DiagramNode[]): DiagramNode | null {
    let fallbackNode: DiagramNode | null = null;
    let largestArea = -1;
    for (const node of nodes) {
      if (node.area > largestArea) {
        largestArea = node.area;
        fallbackNode = node;
      }
    }
    return fallbackNode;
  }

  /** The largest diagram (by content area) that is not current, not yet processed and not already a child. */
  findFallbackChild(
    currentDiagramName: string,
    processed: ReadonlySet<string>,
    usedChildren: ReadonlySet<string>
  ): string | null {
    const candidates: Diagram[] = [];

    for (const [candidateName, candidateDiagram] of this.diagrams.entries()) {
      if (candidateName === currentDiagramName) continue;
      if (processed.has(candidateName)) continue;
      if (usedChildren.has(candidateName)) continue;
      candidates.push(candidateDiagram);
    }

    if (candidates.length === 0) return null;

    candidates.sort((a, b) => Bounds.area(b.contentBounds) - Bounds.area(a.contentBounds));
    return candidates[0].name;
  }
}

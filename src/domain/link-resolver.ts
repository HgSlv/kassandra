import { Diagram, DiagramNode } from './diagram';
import type { ExplicitLinks } from './link-manifest';
import { Link } from './link';

export const normalizeName = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The child diagram a node links to and why. */
export interface NodeLink {
  readonly childName: string;
  readonly via: Link['via'];
}

/**
 * Decides which child diagram, if any, a node of a parent diagram links to: an explicit
 * manifest link first, else a node label naming another diagram.
 */
export class LinkResolver {
  constructor(
    private readonly diagrams: ReadonlyMap<string, Diagram>,
    private readonly explicitLinks: ExplicitLinks = new Map()
  ) {}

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

  resolveNode(node: DiagramNode, diagramName: string): NodeLink | null {
    const explicitChildName = this.explicitLinks.get(diagramName)?.get(node.index);
    if (explicitChildName !== undefined) {
      return { childName: explicitChildName, via: 'manifest' };
    }
    const childName = this.resolveNodeLabels(node.labels, diagramName);
    return childName ? { childName, via: 'label' } : null;
  }

  /**
   * Whether any node label of the diagram names another diagram. Manifest links are not
   * counted, so declaring a link never changes how the diagram itself is framed.
   */
  hasLinkableChildren(diagramName: string): boolean {
    const diagram = this.diagrams.get(diagramName);
    if (!diagram) return false;
    return diagram.nodes.some((node) => this.resolveNodeLabels(node.labels, diagramName) !== null);
  }
}

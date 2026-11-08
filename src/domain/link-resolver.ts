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
  /** Diagram names by normalized name, each list in catalog order. */
  private readonly namesByNormalizedName = new Map<string, string[]>();
  private readonly childNamesCache = new Map<string, readonly string[]>();

  constructor(
    private readonly diagrams: ReadonlyMap<string, Diagram>,
    private readonly explicitLinks: ExplicitLinks = new Map()
  ) {
    for (const name of diagrams.keys()) {
      const normalized = normalizeName(name);
      this.namesByNormalizedName.set(normalized, [...(this.namesByNormalizedName.get(normalized) ?? []), name]);
    }
  }

  /** Exact name match first, then the first diagram (in catalog order) whose normalized name matches. */
  resolveChildDiagramName(nodeText: string, currentDiagramName: string): string | null {
    if (this.diagrams.has(nodeText) && nodeText !== currentDiagramName) {
      return nodeText;
    }

    const candidates = this.namesByNormalizedName.get(normalizeName(nodeText)) ?? [];
    return candidates.find((candidateName) => candidateName !== currentDiagramName) ?? null;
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

  /** The distinct diagrams the diagram's nodes link to, explicitly or by name, in node order. */
  childNames(diagramName: string): readonly string[] {
    const cached = this.childNamesCache.get(diagramName);
    if (cached) return cached;
    const nodes = this.diagrams.get(diagramName)?.nodes ?? [];
    const names = [...new Set(nodes.flatMap((node) => this.resolveNode(node, diagramName)?.childName ?? []))];
    this.childNamesCache.set(diagramName, names);
    return names;
  }

  /** Whether any node of the diagram links to a child diagram, explicitly or by name. */
  hasLinkableChildren(diagramName: string): boolean {
    return this.childNames(diagramName).length > 0;
  }
}

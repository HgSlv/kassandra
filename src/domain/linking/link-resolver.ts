import { Diagram, DiagramNode } from '../diagram';
import { ExplicitLinks, Link } from './link';

export const normalizeName = (value: string): string => value.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');

export interface NodeLink {
  readonly childName: string;
  readonly via: Link['via'];
}

/** An explicit manifest link wins over a node label that names another diagram. */
export class LinkResolver {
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

  resolveChildDiagramName(label: string, currentDiagramName: string): string | null {
    if (this.diagrams.has(label) && label !== currentDiagramName) {
      return label;
    }

    const similarNames = this.namesByNormalizedName.get(normalizeName(label)) ?? [];
    return similarNames.find((similarName) => similarName !== currentDiagramName) ?? null;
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

  childNames(diagramName: string): readonly string[] {
    const cached = this.childNamesCache.get(diagramName);
    if (cached) return cached;
    const nodes = this.diagrams.get(diagramName)?.nodes ?? [];
    const names = [...new Set(nodes.flatMap((node) => this.resolveNode(node, diagramName)?.childName ?? []))];
    this.childNamesCache.set(diagramName, names);
    return names;
  }

  hasLinkableChildren(diagramName: string): boolean {
    return this.childNames(diagramName).length > 0;
  }
}

import { Diagram, DiagramNode } from '../diagram';
import { ExplicitLinks, Link } from './link';

/** Unicode counts `ℹ` as a letter, and the invisible selector that ends emoji such as `⚙️` as a mark. */
const EMOJI_PARTS = /[\p{Extended_Pictographic}\p{Variation_Selector}]/gu;
const NOT_LETTER_OR_DIGIT = /[^\p{L}\p{Mn}\p{Mc}\p{Nd}]/gu;

/** macOS can store an accented file name as separate characters; NFC joins them. */
export const normalizeName = (value: string): string =>
  value.normalize('NFC').toLowerCase().replace(EMOJI_PARTS, '').replace(NOT_LETTER_OR_DIGIT, '');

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

    const normalizedLabel = normalizeName(label);
    if (normalizedLabel === '') return null;

    const similarNames = this.namesByNormalizedName.get(normalizedLabel) ?? [];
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

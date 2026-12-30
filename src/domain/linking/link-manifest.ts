import { Diagram, diagramCatalog, DiagramNode } from '../diagram';
import { ExplicitLinks } from './link';
import { normalizeName } from './link-resolver';

export const LINK_MANIFEST_FILE = 'kassandra.json';

/** One declared link: nodes of `diagram` labelled `node` link to the `target` diagram. */
export interface ManifestLink {
  readonly diagram: string;
  readonly node: string;
  readonly target: string;
}

export class ManifestError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(problems.join('\n'));
    this.name = 'ManifestError';
  }
}

export interface ResolvedManifest {
  readonly links: ExplicitLinks;
  readonly skippedLinkNotes: readonly string[];
}

const MANIFEST_KEYS = ['links'];
const LINK_KEYS: readonly (keyof ManifestLink)[] = ['diagram', 'node', 'target'];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const unknownKeys = (record: Record<string, unknown>, allowed: readonly string[]): string[] =>
  Object.keys(record).filter((key) => !allowed.includes(key));

function readLink(entry: unknown, location: string, problems: string[]): ManifestLink | null {
  if (!isRecord(entry)) {
    problems.push(`${location}: expected an object with "diagram", "node" and "target"`);
    return null;
  }

  const entryProblems = unknownKeys(entry, LINK_KEYS).map((key) => `${location}: unknown key "${key}"`);
  for (const key of LINK_KEYS) {
    const value = entry[key];
    if (value === undefined) {
      entryProblems.push(`${location}: "${key}" is missing`);
    } else if (typeof value !== 'string' || value.length === 0) {
      entryProblems.push(`${location}: "${key}" must be a non-empty string`);
    }
  }

  problems.push(...entryProblems);
  if (entryProblems.length > 0) return null;
  return { diagram: String(entry.diagram), node: String(entry.node), target: String(entry.target) };
}

function findUnrenderedName(entry: unknown, unrenderedNames: ReadonlySet<string>): string | undefined {
  const names = isRecord(entry) ? [entry.diagram, entry.target] : [];
  return names.find((name): name is string => typeof name === 'string' && unrenderedNames.has(name));
}

function findNodesLabelled(label: string, diagram: Diagram): DiagramNode[] {
  const exactMatches = diagram.nodes.filter((node) => node.labels.includes(label));
  if (exactMatches.length > 0) return exactMatches;

  const normalizedLabel = normalizeName(label);
  if (normalizedLabel.length === 0) return [];
  return diagram.nodes.filter((node) => node.labels.some((nodeLabel) => normalizeName(nodeLabel) === normalizedLabel));
}

const listFirstLabels = (diagram: Diagram): string =>
  Array.from(new Set(diagram.nodes.flatMap((node) => node.labels.slice(0, 1)))).join(', ');

function readLinkEntries(rawManifest: unknown, problems: string[]): readonly unknown[] {
  if (!isRecord(rawManifest)) {
    problems.push(`${LINK_MANIFEST_FILE}: expected an object with a "links" array`);
    return [];
  }
  for (const key of unknownKeys(rawManifest, MANIFEST_KEYS)) {
    problems.push(`${LINK_MANIFEST_FILE}: unknown key "${key}"`);
  }
  if (rawManifest.links === undefined) {
    problems.push(`${LINK_MANIFEST_FILE}: "links" is missing`);
  } else if (!Array.isArray(rawManifest.links)) {
    problems.push(`${LINK_MANIFEST_FILE}: "links" must be an array`);
  }
  return Array.isArray(rawManifest.links) ? rawManifest.links : [];
}

function findNameProblems(
  link: ManifestLink,
  matchingNodes: readonly DiagramNode[],
  catalog: ReadonlyMap<string, Diagram>
): string[] {
  const problems: string[] = [];
  const knownDiagrams = Array.from(catalog.keys()).join(', ');
  const diagram = catalog.get(link.diagram);
  if (!diagram) {
    problems.push(`diagram "${link.diagram}" is not a diagram (diagrams: ${knownDiagrams})`);
  }
  if (!catalog.has(link.target)) {
    problems.push(`target "${link.target}" is not a diagram (diagrams: ${knownDiagrams})`);
  }
  if (link.diagram === link.target) {
    problems.push(`diagram "${link.diagram}" cannot link to itself`);
  }
  if (diagram && matchingNodes.length === 0) {
    problems.push(`node "${link.node}" not found in diagram "${link.diagram}" (nodes: ${listFirstLabels(diagram)})`);
  }
  return problems;
}

interface LinkedNode {
  readonly target: string;
  readonly firstEntryIndex: number;
}

function linkNodesUnlessConflicting(
  link: ManifestLink,
  entryIndex: number,
  nodes: readonly DiagramNode[],
  linkedNodes: Map<number, LinkedNode>
): string | null {
  const conflicting = nodes
    .map((node) => linkedNodes.get(node.index))
    .find((linked) => linked !== undefined && linked.target !== link.target);
  if (conflicting) {
    return `node "${link.node}" in diagram "${link.diagram}" is already linked to "${conflicting.target}" by links[${conflicting.firstEntryIndex}]`;
  }
  for (const node of nodes) {
    if (!linkedNodes.has(node.index)) {
      linkedNodes.set(node.index, { target: link.target, firstEntryIndex: entryIndex });
    }
  }
  return null;
}

/** Throws a ManifestError listing every problem; links that name an unrendered diagram are skipped instead. */
export function resolveLinkManifest(
  rawManifest: unknown,
  diagrams: readonly Diagram[],
  unrenderedNames: ReadonlySet<string> = new Set()
): ResolvedManifest {
  if (rawManifest === undefined) return { links: new Map(), skippedLinkNotes: [] };

  const problems: string[] = [];
  const skippedLinkNotes: string[] = [];
  const catalog = diagramCatalog(diagrams);
  const linkedNodesByDiagram = new Map<string, Map<number, LinkedNode>>();

  readLinkEntries(rawManifest, problems).forEach((entry, entryIndex) => {
    const location = `${LINK_MANIFEST_FILE} links[${entryIndex}]`;
    const unrenderedName = findUnrenderedName(entry, unrenderedNames);
    if (unrenderedName !== undefined) {
      skippedLinkNotes.push(`${location} was skipped: diagram "${unrenderedName}" could not be rendered`);
      return;
    }
    const link = readLink(entry, location, problems);
    if (!link) return;

    const diagram = catalog.get(link.diagram);
    const matchingNodes = diagram ? findNodesLabelled(link.node, diagram) : [];
    const nameProblems = findNameProblems(link, matchingNodes, catalog);
    problems.push(...nameProblems.map((problem) => `${location}: ${problem}`));
    if (nameProblems.length > 0) return;

    const linkedNodes = linkedNodesByDiagram.get(link.diagram) ?? new Map<number, LinkedNode>();
    linkedNodesByDiagram.set(link.diagram, linkedNodes);
    const conflict = linkNodesUnlessConflicting(link, entryIndex, matchingNodes, linkedNodes);
    if (conflict) problems.push(`${location}: ${conflict}`);
  });

  if (problems.length > 0) throw new ManifestError(problems);
  const links = new Map(
    Array.from(linkedNodesByDiagram, ([diagramName, linkedNodes]) => [
      diagramName,
      new Map(Array.from(linkedNodes, ([nodeIndex, { target }]) => [nodeIndex, target]))
    ])
  );
  return { links, skippedLinkNotes };
}

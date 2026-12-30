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

/** The `kassandra.json` sidecar that declares links between diagrams explicitly. */
export interface LinkManifest {
  readonly links: readonly ManifestLink[];
}

/** Every problem found in a link manifest; the message lists one problem per line. */
export class ManifestError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(problems.join('\n'));
    this.name = 'ManifestError';
  }
}

/** Holds a skipped link's place, so problems name the others by their index in the file; JSON cannot contain it. */
const SKIPPED_LINK = undefined;

const MANIFEST_KEYS = ['links'];
const LINK_KEYS: readonly (keyof ManifestLink)[] = ['diagram', 'node', 'target'];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const unknownKeys = (record: Record<string, unknown>, allowed: readonly string[]): string[] =>
  Object.keys(record).filter((key) => !allowed.includes(key));

/** Shape-checks one `links[]` entry, returning it when well formed. */
function readLink(entry: unknown, where: string, problems: string[]): ManifestLink | null {
  if (!isRecord(entry)) {
    problems.push(`${where}: expected an object with "diagram", "node" and "target"`);
    return null;
  }

  const entryProblems = unknownKeys(entry, LINK_KEYS).map((key) => `${where}: unknown key "${key}"`);
  for (const key of LINK_KEYS) {
    const value = entry[key];
    if (value === undefined) {
      entryProblems.push(`${where}: "${key}" is missing`);
    } else if (typeof value !== 'string' || value.length === 0) {
      entryProblems.push(`${where}: "${key}" must be a non-empty string`);
    }
  }

  problems.push(...entryProblems);
  if (entryProblems.length > 0) return null;
  return { diagram: String(entry.diagram), node: String(entry.node), target: String(entry.target) };
}

/**
 * Skips the links whose diagram or target is one of `unavailableNames`, leaving everything else for
 * validation untouched. Returns the manifest without them and one note per skipped link.
 */
export function skipManifestLinksTo(
  raw: unknown,
  unavailableNames: ReadonlySet<string>
): { manifest: unknown; skipped: string[] } {
  if (!isRecord(raw) || !Array.isArray(raw.links) || unavailableNames.size === 0) {
    return { manifest: raw, skipped: [] };
  }

  const skipped: string[] = [];
  const links = raw.links.map((entry: unknown, entryIndex: number) => {
    const names = isRecord(entry) ? [entry.diagram, entry.target] : [];
    const unavailable = names.find((name): name is string => typeof name === 'string' && unavailableNames.has(name));
    if (unavailable === undefined) return entry;
    skipped.push(
      `${LINK_MANIFEST_FILE} links[${entryIndex}] was skipped: diagram "${unavailable}" could not be rendered`
    );
    return SKIPPED_LINK;
  });
  return { manifest: { ...raw, links }, skipped };
}

/** Nodes with a label equal to `nodeText`, else nodes whose label matches it by normalized name. */
export function findManifestNodes(diagram: Diagram, nodeText: string): DiagramNode[] {
  const exact = diagram.nodes.filter((node) => node.labels.includes(nodeText));
  if (exact.length > 0) return exact;

  const normalized = normalizeName(nodeText);
  if (normalized.length === 0) return [];
  return diagram.nodes.filter((node) => node.labels.some((label) => normalizeName(label) === normalized));
}

const nodeNames = (diagram: Diagram): string =>
  Array.from(new Set(diagram.nodes.flatMap((node) => node.labels.slice(0, 1)))).join(', ');

/** The manifest's `links` entries, unchecked; reports what is wrong with the manifest around them. */
function readEntries(raw: unknown, problems: string[]): readonly unknown[] {
  if (!isRecord(raw)) {
    problems.push(`${LINK_MANIFEST_FILE}: expected an object with a "links" array`);
    return [];
  }
  for (const key of unknownKeys(raw, MANIFEST_KEYS)) {
    problems.push(`${LINK_MANIFEST_FILE}: unknown key "${key}"`);
  }
  if (raw.links === undefined) {
    problems.push(`${LINK_MANIFEST_FILE}: "links" is missing`);
  } else if (!Array.isArray(raw.links)) {
    problems.push(`${LINK_MANIFEST_FILE}: "links" must be an array`);
  }
  return Array.isArray(raw.links) ? raw.links : [];
}

/** Every diagram or node the link names that does not exist, given the `nodes` it matches, and a link from a diagram to itself. */
function findNameProblems(
  link: ManifestLink,
  nodes: readonly DiagramNode[],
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
  if (diagram && nodes.length === 0) {
    problems.push(`node "${link.node}" not found in diagram "${link.diagram}" (nodes: ${nodeNames(diagram)})`);
  }
  return problems;
}

/** Where a node links to, and the index of the manifest entry that first said so. */
interface LinkedNode {
  readonly target: string;
  readonly entryIndex: number;
}

/** Links the nodes, or none of them and returns the problem when one already links elsewhere. */
function linkNodesToTarget(
  link: ManifestLink,
  entryIndex: number,
  nodes: readonly DiagramNode[],
  linkedNodes: Map<number, LinkedNode>
): string | null {
  for (const node of nodes) {
    const existing = linkedNodes.get(node.index);
    if (existing && existing.target !== link.target) {
      return `node "${link.node}" in diagram "${link.diagram}" is already linked to "${existing.target}" by links[${existing.entryIndex}]`;
    }
  }
  for (const node of nodes) {
    if (!linkedNodes.has(node.index)) linkedNodes.set(node.index, { target: link.target, entryIndex });
  }
  return null;
}

/**
 * Validates a parsed `kassandra.json` against the diagrams and resolves its links to nodes.
 * `undefined` (no manifest) declares no links. Throws a ManifestError listing every problem.
 */
export function resolveLinkManifest(raw: unknown, diagrams: readonly Diagram[]): ExplicitLinks {
  if (raw === undefined) return new Map();

  const problems: string[] = [];
  const catalog = diagramCatalog(diagrams);
  const linkedNodesByDiagram = new Map<string, Map<number, LinkedNode>>();

  readEntries(raw, problems).forEach((entry, entryIndex) => {
    if (entry === SKIPPED_LINK) return;
    const where = `${LINK_MANIFEST_FILE} links[${entryIndex}]`;
    const link = readLink(entry, where, problems);
    if (!link) return;

    const diagram = catalog.get(link.diagram);
    const nodes = diagram ? findManifestNodes(diagram, link.node) : [];
    const nameProblems = findNameProblems(link, nodes, catalog);
    problems.push(...nameProblems.map((problem) => `${where}: ${problem}`));
    if (nameProblems.length > 0) return;

    const linkedNodes = linkedNodesByDiagram.get(link.diagram) ?? new Map<number, LinkedNode>();
    linkedNodesByDiagram.set(link.diagram, linkedNodes);
    const conflict = linkNodesToTarget(link, entryIndex, nodes, linkedNodes);
    if (conflict) problems.push(`${where}: ${conflict}`);
  });

  if (problems.length > 0) throw new ManifestError(problems);
  return new Map(
    Array.from(linkedNodesByDiagram, ([diagramName, linkedNodes]) => [
      diagramName,
      new Map(Array.from(linkedNodes, ([nodeIndex, { target }]) => [nodeIndex, target]))
    ])
  );
}

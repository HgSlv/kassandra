import { Diagram } from './diagram';
import { ExplicitLinks } from './link-manifest';
import { LinkResolver, normalizeName } from './link-resolver';

const OVERVIEW_BASE_NAME = 'kassandra-overview';

/** `kassandra-overview`, or that name with a number when a diagram already has it (exactly or by normalized name). */
export function overviewDiagramName(takenNames: readonly string[]): string {
  const taken = new Set(takenNames.flatMap((name) => [name, normalizeName(name)]));
  let candidate = OVERVIEW_BASE_NAME;
  for (let suffix = 2; taken.has(candidate) || taken.has(normalizeName(candidate)); suffix += 1) {
    candidate = `${OVERVIEW_BASE_NAME}-${suffix}`;
  }
  return candidate;
}

/**
 * The diagrams the overview shows a card for: the root, then entry points of whatever the root
 * cannot reach. Each pick is a diagram no other still-unreachable diagram links to (else the first
 * one, for a cycle), and everything it reaches counts as covered, so a diagram linked only from
 * another orphan is not a card of its own.
 */
export function selectOverviewMembers(
  diagrams: readonly Diagram[],
  rootName: string,
  explicitLinks: ExplicitLinks = new Map()
): string[] {
  const catalog = new Map(diagrams.map((diagram) => [diagram.name, diagram]));
  const resolver = new LinkResolver(catalog, explicitLinks);
  const childrenOf = new Map(
    diagrams.map((diagram) => [
      diagram.name,
      diagram.nodes.flatMap((node) => resolver.resolveNode(node, diagram.name)?.childName ?? [])
    ])
  );

  const reachCache = new Map<string, ReadonlySet<string>>();
  const reachFrom = (start: string): ReadonlySet<string> => {
    const cached = reachCache.get(start);
    if (cached) return cached;
    const reached = new Set([start]);
    const pending = [start];
    for (let name = pending.pop(); name !== undefined; name = pending.pop()) {
      for (const child of childrenOf.get(name) ?? []) {
        if (!reached.has(child)) {
          reached.add(child);
          pending.push(child);
        }
      }
    }
    reachCache.set(start, reached);
    return reached;
  };

  const covered = new Set(reachFrom(rootName));
  const members = [rootName];
  for (;;) {
    const uncovered = diagrams.map((diagram) => diagram.name).filter((name) => !covered.has(name));
    if (uncovered.length === 0) return members;
    const entryPoint =
      uncovered.find((name) => !uncovered.some((other) => other !== name && reachFrom(other).has(name))) ??
      uncovered[0];
    members.push(entryPoint);
    reachFrom(entryPoint).forEach((name) => covered.add(name));
  }
}

/** Mermaid entity codes for the characters a quoted flowchart label would otherwise interpret. */
const escapeLabel = (text: string): string =>
  text
    .replace(/#/g, '#35;')
    .replace(/"/g, '#quot;')
    .replace(/&/g, '#amp;')
    .replace(/</g, '#lt;')
    .replace(/>/g, '#gt;')
    .replace(/`/g, '#96;');

/** Columns of about 3:2 that leave the fewest empty cells in the last row; ties go to fewer columns. */
export function overviewColumns(count: number): number {
  const base = Math.ceil(Math.sqrt(count * 1.5));
  const emptyCells = (columns: number): number => (columns - (count % columns)) % columns;
  return [base, base + 1, base + 2].reduce((best, columns) =>
    emptyCells(columns) < emptyCells(best) ? columns : best
  );
}

/**
 * Mermaid flowchart with one node per name, labelled with the name so that name matching links each
 * node to its diagram. Invisible links (`a ~~~ b`) from each node to the one a column below lay the
 * nodes out as a grid of about 3:2 (see overviewColumns).
 */
export function buildOverviewSource(names: readonly string[]): string {
  const columns = overviewColumns(names.length);
  const ids = names.map((_name, index) => `d${index}`);
  const nodes = names.map((name, index) => `  ${ids[index]}["${escapeLabel(name)}"]`);
  const grid = ids.flatMap((id, index) =>
    index + columns < ids.length ? [`  ${id} ~~~ ${ids[index + columns]}`] : []
  );
  return ['flowchart TD', ...nodes, ...grid, ''].join('\n');
}

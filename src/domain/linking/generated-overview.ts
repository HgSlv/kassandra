import { Diagram, diagramCatalog, diagramNames } from '../diagram';
import { ExplicitLinks } from './link';
import { LinkResolver, normalizeName } from './link-resolver';

const OVERVIEW_BASE_NAME = 'kassandra-overview';
const GRID_ASPECT_RATIO = 3 / 2;

export function overviewDiagramName(takenNames: readonly string[]): string {
  const taken = new Set(takenNames.map(normalizeName));
  let candidate = OVERVIEW_BASE_NAME;
  for (let suffix = 2; taken.has(normalizeName(candidate)); suffix += 1) {
    candidate = `${OVERVIEW_BASE_NAME}-${suffix}`;
  }
  return candidate;
}

/** The root, then one entry point into each group of diagrams it cannot reach; the rest are reached through those. */
export function selectOverviewMembers(
  diagrams: readonly Diagram[],
  rootName: string,
  explicitLinks: ExplicitLinks = new Map()
): string[] {
  const resolver = new LinkResolver(diagramCatalog(diagrams), explicitLinks);

  const reachCache = new Map<string, ReadonlySet<string>>();
  const reachFrom = (start: string): ReadonlySet<string> => {
    const cached = reachCache.get(start);
    if (cached) return cached;
    const reached = new Set([start]);
    const pending = [start];
    for (let name = pending.pop(); name !== undefined; name = pending.pop()) {
      for (const child of resolver.childNames(name)) {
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
    const uncovered = diagramNames(diagrams).filter((name) => !covered.has(name));
    if (uncovered.length === 0) return members;
    const isEntryPoint = (name: string): boolean =>
      !uncovered.some((other) => other !== name && reachFrom(other).has(name));
    const [firstOfCycle] = uncovered;
    const entryPoint = uncovered.find(isEntryPoint) ?? firstOfCycle;
    members.push(entryPoint);
    reachFrom(entryPoint).forEach((name) => covered.add(name));
  }
}

const escapeQuotedLabel = (text: string): string =>
  text
    .replace(/#/g, '#35;')
    .replace(/"/g, '#quot;')
    .replace(/&/g, '#amp;')
    .replace(/</g, '#lt;')
    .replace(/>/g, '#gt;')
    .replace(/`/g, '#96;');

export function overviewColumns(count: number): number {
  const fewestColumns = Math.ceil(Math.sqrt(count * GRID_ASPECT_RATIO));
  const emptyCellsInLastRow = (columns: number): number => (columns - (count % columns)) % columns;
  return [fewestColumns, fewestColumns + 1, fewestColumns + 2].reduce((best, columns) =>
    emptyCellsInLastRow(columns) < emptyCellsInLastRow(best) ? columns : best
  );
}

/** Each node is labelled with a diagram's name so that name matching links it to that diagram. */
export function buildOverviewSource(names: readonly string[]): string {
  const columns = overviewColumns(names.length);
  const nodeIds = names.map((_name, index) => `d${index}`);
  const nodes = names.map((name, index) => `  ${nodeIds[index]}["${escapeQuotedLabel(name)}"]`);
  const invisibleLinksDownColumns = nodeIds.flatMap((nodeId, index) =>
    index + columns < nodeIds.length ? [`  ${nodeId} ~~~ ${nodeIds[index + columns]}`] : []
  );
  return ['flowchart TD', ...nodes, ...invisibleLinksDownColumns, ''].join('\n');
}

import type { Edge, Node } from '@colbymchenry/codegraph';

const TYPE_KINDS: ReadonlySet<Node['kind']> = new Set([
  'class',
  'struct',
  'interface',
  'trait',
  'protocol',
  'enum',
  'union'
]);
const FUNCTION_KINDS: ReadonlySet<Node['kind']> = new Set(['function', 'method', 'component']);

/** Looks like the `/` in C++'s `operator/`, which would otherwise split the path. */
const DIVISION_SLASH = '\u2215';

const isType = ({ kind }: Node): boolean => TYPE_KINDS.has(kind);
const isFunction = ({ kind }: Node): boolean => FUNCTION_KINDS.has(kind);

/** CodeGraph names Java's nameless classes `<Shape$anon@12>`. */
const isNameless = ({ name }: Node): boolean => name.startsWith('<');

const nameOf = (node: Node): string => `${node.name}${isFunction(node) ? '()' : ''}`.replaceAll('/', DIVISION_SLASH);

/** Go lists a method under both its file and its type, so the type wins. */
function readParents(nodeById: ReadonlyMap<string, Node>, edges: readonly Edge[]): Map<Node, Node> {
  const parents = new Map<Node, Node>();
  for (const { kind, source, target } of edges) {
    const [parent, child] = [nodeById.get(source), nodeById.get(target)];
    if (kind !== 'contains' || !parent || !child || parent.filePath !== child.filePath) continue;
    if (!parents.has(child) || isType(parent)) parents.set(child, parent);
  }
  return parents;
}

interface Place {
  readonly path: string;
  /** What lies inside a function belongs to that function. */
  readonly isClosed: boolean;
}

function placeIn(parent: Place, node: Node): Place {
  if (parent.isClosed) return parent;
  if (isNameless(node)) return { path: parent.path, isClosed: true };
  if (isType(node) || isFunction(node)) {
    return { path: `${parent.path}/${nameOf(node)}`, isClosed: isFunction(node) };
  }
  return parent;
}

/** Where each node is drawn, as `cart.ts/Cart/total()`. */
export function readSymbolPaths(nodeById: ReadonlyMap<string, Node>, edges: readonly Edge[]): Map<Node, string> {
  const parents = readParents(nodeById, edges);
  const places = new Map<Node, Place>();
  const placeOf = (node: Node): Place => {
    const known = places.get(node);
    if (known) return known;
    const file: Place = { path: node.filePath, isClosed: false };
    places.set(node, file);
    const parent = parents.get(node);
    const place = placeIn(parent ? placeOf(parent) : file, node);
    places.set(node, place);
    return place;
  };
  return new Map([...nodeById.values()].map((node) => [node, placeOf(node).path]));
}

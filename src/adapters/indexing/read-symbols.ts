import type { Edge, Node } from '@colbymchenry/codegraph';
import { CodePath } from '../../domain';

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
  const parentByChild = new Map<Node, Node>();
  for (const { kind, source, target } of edges) {
    const [parent, child] = [nodeById.get(source), nodeById.get(target)];
    if (kind !== 'contains' || !parent || !child || parent.filePath !== child.filePath) continue;
    if (!parentByChild.has(child) || isType(parent)) parentByChild.set(child, parent);
  }
  return parentByChild;
}

interface Place {
  readonly path: CodePath;
  readonly hidesContents: boolean;
}

function placeIn(parent: Place, node: Node): Place {
  if (parent.hidesContents) return parent;
  if (isNameless(node)) return { path: parent.path, hidesContents: true };
  if (isType(node) || isFunction(node)) {
    return { path: `${parent.path}/${nameOf(node)}`, hidesContents: isFunction(node) };
  }
  return parent;
}

export function readSymbolPaths(nodeById: ReadonlyMap<string, Node>, edges: readonly Edge[]): Map<Node, CodePath> {
  const parentByChild = readParents(nodeById, edges);
  const placeByNode = new Map<Node, Place>();
  const placeOf = (node: Node): Place => {
    const known = placeByNode.get(node);
    if (known) return known;
    const file: Place = { path: node.filePath, hidesContents: false };
    placeByNode.set(node, file);
    const parent = parentByChild.get(node);
    const place = placeIn(parent ? placeOf(parent) : file, node);
    placeByNode.set(node, place);
    return place;
  };
  return new Map([...nodeById.values()].map((node) => [node, placeOf(node).path]));
}

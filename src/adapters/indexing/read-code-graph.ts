import { createRequire } from 'module';
import * as os from 'os';
import * as path from 'path';
import type * as CodeGraphPackage from '@colbymchenry/codegraph';
import type { CodeGraph as CodeGraphIndex, Edge, Node } from '@colbymchenry/codegraph';
import * as fs from 'fs-extra';
import { CodeDependency, CodeGraph, CodePath } from '../../domain';
import { copyRepoAround } from './copy-repo-around';
import { readSymbolPaths } from './read-symbols';

/** CodeGraph skips these as build output, but git listed the files, so they are source. */
const KEEP_COMMITTED_FOLDERS = ['!out/', '!build/', '!dist/', '!target/', ''].join('\n');

/** Loads CodeGraph only when asked to: `kassandra build` must also run where CodeGraph does not. */
function openIndex(repoDir: string): Promise<CodeGraphIndex> {
  process.env.CODEGRAPH_TELEMETRY = '0';
  const { CodeGraph: Index } = createRequire(__filename)('@colbymchenry/codegraph') as typeof CodeGraphPackage;
  return Index.init(repoDir);
}

const definesNothing = (nodes: readonly Node[]): boolean =>
  nodes.every(({ kind }) => kind === 'file' || kind === 'import' || kind === 'export');

const isBarrel = (file: string, nodes: readonly Node[]): boolean =>
  /^index\.\w+$/.test(path.posix.basename(file)) && definesNothing(nodes);

/** Below this, CodeGraph went by the called name, so `source.load()` could be any class with a `load`. */
const SURE_CALL_CONFIDENCE_BETWEEN_FILES = 0.8;

/** Inside one file a name says more: there `this.build()` nearly always is the `build` that CodeGraph found. */
const SURE_CALL_CONFIDENCE_IN_FILE = 0.7;

const confidenceOf = ({ metadata }: Edge): number =>
  typeof metadata?.confidence === 'number' ? metadata.confidence : 1;

/** CodeGraph is sure of a name that occurs once, but `this.build()` need not be the only class with a `build`. */
function isMatchedByNameAlone(edge: Edge, source: Node, target: Node): boolean {
  if (edge.kind !== 'calls') return false;
  const isOnlyMethodWithThatName = edge.metadata?.resolvedBy === 'exact-match' && target.kind === 'method';
  if (source.filePath === target.filePath) return confidenceOf(edge) < SURE_CALL_CONFIDENCE_IN_FILE;
  return confidenceOf(edge) < SURE_CALL_CONFIDENCE_BETWEEN_FILES || isOnlyMethodWithThatName;
}

/** `heuristic` edges point from an interface to its implementations, and from code to its tests. */
const isGuess = (edge: Edge, source: Node, target: Node): boolean =>
  edge.provenance === 'heuristic' || isMatchedByNameAlone(edge, source, target);

function readDependencies(
  edges: readonly Edge[],
  nodeById: ReadonlyMap<string, Node>,
  symbolPaths: ReadonlyMap<Node, CodePath>
): CodeDependency[] {
  const dependencies = new Map<string, CodeDependency>();
  for (const edge of edges) {
    const [from, to] = [nodeById.get(edge.source), nodeById.get(edge.target)];
    if (!from || !to || edge.kind === 'contains' || isGuess(edge, from, to)) continue;
    const isInOneFile = from.filePath === to.filePath;
    const endOf = (node: Node): CodePath => (isInOneFile && symbolPaths.get(node)) || node.filePath;
    const [source, target] = [endOf(from), endOf(to)];
    if (source !== target) dependencies.set(`${source}\0${target}`, { source, target });
  }
  return [...dependencies.values()];
}

function readFilesUnder(folderPrefix: string, index: CodeGraphIndex): CodeGraph {
  const indexedFiles = index.getFiles().map(({ path: file }) => ({ file, nodes: index.getNodesInFile(file) }));
  // CodeGraph's order decides ties between groups, and it can change with the nodes asked for, so ask for them all.
  const edges = index.getOutgoingEdgesFrom(indexedFiles.flatMap(({ nodes }) => nodes.map(({ id }) => id)));
  // CodeGraph lists some settings files, such as GitHub workflows, without finding anything in them.
  const codeFiles = indexedFiles
    .filter(({ file, nodes }) => file.startsWith(folderPrefix) && nodes.length > 0)
    .map(({ file, nodes }) => {
      const filePath = file.slice(folderPrefix.length);
      return { file: filePath, nodes: nodes.map((node) => ({ ...node, filePath })) };
    });
  const files = codeFiles.map(({ file }) => file).sort();
  const nodeById = new Map(codeFiles.flatMap(({ nodes }) => nodes.map((node) => [node.id, node])));
  const symbolPaths = readSymbolPaths(nodeById, edges);
  const fileNames = new Set(files);
  return {
    files,
    symbols: [...new Set(symbolPaths.values())].filter((symbol) => !fileNames.has(symbol)),
    dependencies: readDependencies(edges, nodeById, symbolPaths),
    barrels: new Set(codeFiles.filter(({ file, nodes }) => isBarrel(file, nodes)).map(({ file }) => file))
  };
}

/** Indexes a throwaway copy, because CodeGraph writes its index into the folder it reads. */
export async function readCodeGraph(folder: string): Promise<CodeGraph> {
  const copyDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kassandra-map-'));
  try {
    const { folderPrefix } = await copyRepoAround(folder, copyDir);
    await fs.writeFile(path.join(copyDir, '.gitignore'), KEEP_COMMITTED_FOLDERS);
    const index = await openIndex(copyDir);
    try {
      const { success, errors } = await index.indexAll();
      if (!success) throw new Error(`CodeGraph could not index ${folder}: ${errors[0]?.message ?? 'unknown reason'}`);
      const graph = readFilesUnder(folderPrefix, index);
      if (graph.files.length === 0) throw new Error(`No source files that CodeGraph can read in ${folder}`);
      return graph;
    } finally {
      index.close();
    }
  } finally {
    await fs.remove(copyDir);
  }
}

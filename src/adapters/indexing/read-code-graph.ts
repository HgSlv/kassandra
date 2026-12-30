import { createRequire } from 'module';
import * as os from 'os';
import * as path from 'path';
import type * as CodeGraphPackage from '@colbymchenry/codegraph';
import type { CodeGraph as CodeGraphIndex, Edge, Node } from '@colbymchenry/codegraph';
import * as fs from 'fs-extra';
import { CodeGraph, FileDependency } from '../../domain';
import { copyGitFiles } from './copy-git-files';

/** CodeGraph skips these as build output, but git listed the files, so they are source. */
const KEEP_COMMITTED_FOLDERS = ['!out/', '!build/', '!dist/', '!target/', ''].join('\n');

/** Loads CodeGraph only when asked to: `kassandra build` must also run where CodeGraph does not. */
function openIndex(dir: string): Promise<CodeGraphIndex> {
  process.env.CODEGRAPH_TELEMETRY = '0';
  const { CodeGraph: Index } = createRequire(__filename)('@colbymchenry/codegraph') as typeof CodeGraphPackage;
  return Index.init(dir);
}

const definesNothing = (nodes: readonly Node[]): boolean =>
  nodes.every(({ kind }) => kind === 'file' || kind === 'import' || kind === 'export');

const isBarrel = (file: string, nodes: readonly Node[]): boolean =>
  /^index\.\w+$/.test(path.posix.basename(file)) && definesNothing(nodes);

/** Below this, CodeGraph went by the called name, so `source.load()` could be any class with a `load`. */
const SURE_CALL_CONFIDENCE = 0.8;

/** CodeGraph is sure of a name that occurs once, but `this.build()` need not be the only class with a `build`. */
function isMatchedByNameAlone({ kind, metadata }: Edge, target: Node): boolean {
  if (kind !== 'calls') return false;
  const confidence = typeof metadata?.confidence === 'number' ? metadata.confidence : 1;
  return confidence < SURE_CALL_CONFIDENCE || (metadata?.resolvedBy === 'exact-match' && target.kind === 'method');
}

/** `heuristic` edges point from an interface to its implementations, and from code to its tests. */
const isGuess = (edge: Edge, target: Node): boolean =>
  edge.provenance === 'heuristic' || isMatchedByNameAlone(edge, target);

function readDependencies(index: CodeGraphIndex, nodes: readonly Node[]): FileDependency[] {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const dependencies = new Map<string, FileDependency>();
  for (const edge of index.getOutgoingEdgesFrom([...nodeById.keys()])) {
    const [from, to] = [nodeById.get(edge.source), nodeById.get(edge.target)];
    if (!from || !to || from.filePath === to.filePath || edge.kind === 'contains' || isGuess(edge, to)) continue;
    dependencies.set(`${from.filePath}\0${to.filePath}`, { source: from.filePath, target: to.filePath });
  }
  return [...dependencies.values()];
}

function readIndex(index: CodeGraphIndex): CodeGraph {
  const readFiles = index.getFiles().map(({ path: file }) => ({ file, nodes: index.getNodesInFile(file) }));
  // CodeGraph lists some settings files, such as GitHub workflows, without finding anything in them.
  const codeFiles = readFiles.filter(({ nodes }) => nodes.length > 0);
  return {
    files: codeFiles.map(({ file }) => file).sort(),
    dependencies: readDependencies(
      index,
      codeFiles.flatMap(({ nodes }) => nodes)
    ),
    barrels: new Set(codeFiles.filter(({ file, nodes }) => isBarrel(file, nodes)).map(({ file }) => file))
  };
}

function withinFolder({ files, dependencies, barrels }: CodeGraph, folder: string): CodeGraph {
  const isInside = (file: string): boolean => file.startsWith(folder);
  const relative = (file: string): string => file.slice(folder.length);
  return {
    files: files.filter(isInside).map(relative),
    dependencies: dependencies
      .filter(({ source, target }) => isInside(source) && isInside(target))
      .map(({ source, target }) => ({ source: relative(source), target: relative(target) })),
    barrels: new Set([...barrels].filter(isInside).map(relative))
  };
}

/** Indexes a throwaway copy, because CodeGraph writes its index into the folder it reads. */
export async function readCodeGraph(folder: string): Promise<CodeGraph> {
  const copyDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kassandra-map-'));
  try {
    const folderInCopy = await copyGitFiles(folder, copyDir);
    await fs.writeFile(path.join(copyDir, '.gitignore'), KEEP_COMMITTED_FOLDERS);
    const index = await openIndex(copyDir);
    try {
      const { success, errors } = await index.indexAll();
      if (!success) throw new Error(`CodeGraph could not index ${folder}: ${errors[0]?.message ?? 'unknown reason'}`);
      const graph = withinFolder(readIndex(index), folderInCopy);
      if (graph.files.length === 0) throw new Error(`No source files that CodeGraph can read in ${folder}`);
      return graph;
    } finally {
      index.close();
    }
  } finally {
    await fs.remove(copyDir);
  }
}

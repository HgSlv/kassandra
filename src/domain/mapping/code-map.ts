import { escapeQuotedLabel } from '../linking/escape-label';
import { ManifestLink } from '../linking/link-manifest';
import { normalizeName } from '../linking/link-resolver';

/** People can only hold a few models in mind at a time; a folder that outgrows this needs grouping. */
export const MAX_BOXES_PER_DIAGRAM = 7;

export interface FileDependency {
  readonly source: string;
  readonly target: string;
}

/** Paths are relative to the mapped folder and use `/`. */
export interface CodeGraph {
  readonly files: readonly string[];
  readonly dependencies: readonly FileDependency[];
  /** Files that only re-export others. Their folder's diagram leaves them out. */
  readonly barrels: ReadonlySet<string>;
}

export interface FolderDiagram {
  readonly name: string;
  readonly mermaidSource: string;
}

export interface CrowdedFolder {
  readonly folder: string;
  readonly boxCount: number;
}

/** One diagram per folder; a folder's box links to that folder's diagram. */
export interface CodeMap {
  readonly rootName: string;
  readonly diagrams: readonly FolderDiagram[];
  readonly links: readonly ManifestLink[];
  readonly crowdedFolders: readonly CrowdedFolder[];
}

/** The mapped folder itself. */
const ROOT_FOLDER = '';

const parentFolder = (filePath: string): string => filePath.slice(0, Math.max(filePath.lastIndexOf('/'), 0));

const childPath = (folder: string, child: string): string => (folder === ROOT_FOLDER ? child : `${folder}/${child}`);

function foldersAbove(filePath: string): string[] {
  const folders = [parentFolder(filePath)];
  while (folders[0] !== ROOT_FOLDER) folders.unshift(parentFolder(folders[0]));
  return folders;
}

/** The file or folder directly inside `folder` that holds the file, or null when the file is elsewhere. */
function childHolding(filePath: string, folder: string): string | null {
  const prefix = childPath(folder, '');
  return filePath.startsWith(prefix) ? filePath.slice(prefix.length).split('/')[0] : null;
}

/** Names must differ in the way links are matched, and from every file, or a file's box would link to a folder. */
function nameDiagrams(folders: readonly string[], files: readonly string[], rootName: string): Map<string, string> {
  const taken = new Set(files.map((file) => normalizeName(file.slice(file.lastIndexOf('/') + 1))));
  const nameByFolder = new Map<string, string>();
  for (const folder of folders) {
    const baseName = folder === ROOT_FOLDER ? rootName : folder.replaceAll('/', '-');
    let name = baseName;
    for (let suffix = 2; taken.has(normalizeName(name)); suffix += 1) name = `${baseName}-${suffix}`;
    taken.add(normalizeName(name));
    nameByFolder.set(folder, name);
  }
  return nameByFolder;
}

function listBoxes(folder: string, { files, barrels }: CodeGraph): string[] {
  const isOwnBarrel = (file: string): boolean => barrels.has(file) && parentFolder(file) === folder;
  const boxesFor = (shownFiles: readonly string[]): string[] =>
    [...new Set(shownFiles.flatMap((file) => childHolding(file, folder) ?? []))].sort();
  const boxes = boxesFor(files.filter((file) => !isOwnBarrel(file)));
  return boxes.length > 0 ? boxes : boxesFor(files);
}

function drawFolder(folder: string, boxes: readonly string[], dependencies: readonly FileDependency[]): string {
  const boxIndex = new Map(boxes.map((box, index) => [box, index]));
  const indexHolding = (file: string): number | undefined => boxIndex.get(childHolding(file, folder) ?? '');
  const arrows = new Set<string>();
  for (const { source, target } of dependencies) {
    const [from, to] = [indexHolding(source), indexHolding(target)];
    if (from !== undefined && to !== undefined && from !== to) arrows.add(`  n${from} --> n${to}`);
  }
  const nodes = boxes.map((box, index) => `  n${index}["${escapeQuotedLabel(box)}"]`);
  return ['flowchart TD', ...nodes, ...[...arrows].sort(), ''].join('\n');
}

export function mapCode(graph: CodeGraph, rootName: string): CodeMap {
  const folders = [...new Set(graph.files.flatMap(foldersAbove))].sort();
  const nameByFolder = nameDiagrams(folders, graph.files, rootName);

  const diagrams: FolderDiagram[] = [];
  const links: ManifestLink[] = [];
  const crowdedFolders: CrowdedFolder[] = [];
  for (const [folder, name] of nameByFolder) {
    const boxes = listBoxes(folder, graph);
    diagrams.push({ name, mermaidSource: drawFolder(folder, boxes, graph.dependencies) });
    if (boxes.length > MAX_BOXES_PER_DIAGRAM) crowdedFolders.push({ folder, boxCount: boxes.length });
    for (const box of boxes) {
      const target = nameByFolder.get(childPath(folder, box));
      if (target !== undefined) links.push({ diagram: name, node: box, target });
    }
  }
  return { rootName: nameByFolder.get(ROOT_FOLDER) ?? rootName, diagrams, links, crowdedFolders };
}

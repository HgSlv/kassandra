import { CodeDependency, CodeGraph } from './code-graph';
import { Arrow, Box, Drawing, redirectArrows } from './drawing';
import { drawInGroups } from './group-boxes';

/** The mapped folder itself. */
const ROOT_FOLDER = '';

/** What lies directly inside one folder, by name. */
interface FolderContents {
  readonly names: Set<string>;
  readonly dependencies: CodeDependency[];
}

type Contents = ReadonlyMap<string, FolderContents>;

const joinPath = (folder: string, name: string): string => (folder === ROOT_FOLDER ? name : `${folder}/${name}`);

/** Every dependency belongs to one folder: the deepest that holds both ends. */
function readContents({ files, dependencies, barrels }: CodeGraph): Contents {
  const contents = new Map<string, FolderContents>();
  const contentsOf = (folder: string): FolderContents => {
    const known = contents.get(folder) ?? { names: new Set(), dependencies: [] };
    contents.set(folder, known);
    return known;
  };
  const place = (path: string): void => {
    const parts = path.split('/');
    parts.forEach((name, depth) => contentsOf(parts.slice(0, depth).join('/')).names.add(name));
  };

  files.filter((file) => !barrels.has(file)).forEach(place);
  for (const barrel of barrels) {
    const folder = barrel.split('/').slice(0, -1).join('/');
    if (!contents.has(folder)) place(barrel);
  }
  for (const { source, target } of dependencies) {
    const [from, to] = [source.split('/'), target.split('/')];
    const depth = from.findIndex((name, index) => name !== to[index]);
    if (depth === -1 || depth >= to.length) continue;
    const folder = from.slice(0, depth).join('/');
    contents.get(folder)?.dependencies.push({ source: from[depth], target: to[depth] });
  }
  return contents;
}

/** A folder that holds only one folder is joined with it, so that nobody has to click through single boxes. */
function drawBox(name: string, folder: string, contents: Contents): Box {
  const names = [name];
  let path = joinPath(folder, name);
  for (;;) {
    const [onlyName, ...others] = contents.get(path)?.names ?? [];
    if (onlyName === undefined || others.length > 0 || !contents.has(joinPath(path, onlyName))) break;
    names.push(onlyName);
    path = joinPath(path, onlyName);
  }
  const label = names.join('/');
  return contents.has(path)
    ? { label, isFolder: true, opens: drawFolder(path, label, contents) }
    : { label, isFolder: false };
}

function drawFolder(folder: string, title: string, contents: Contents): Drawing {
  const { names, dependencies } = contents.get(folder) ?? { names: [], dependencies: [] };
  const boxByName = new Map([...names].sort().map((name) => [name, drawBox(name, folder, contents)]));
  const arrows = dependencies.flatMap(({ source, target }): Arrow[] => {
    const [from, to] = [boxByName.get(source), boxByName.get(target)];
    return from && to ? [{ from, to, weight: 1 }] : [];
  });
  return drawInGroups({ title, boxes: [...boxByName.values()], arrows: redirectArrows(arrows, (box) => box) });
}

export const drawFolders = (graph: CodeGraph, title: string): Drawing =>
  drawFolder(ROOT_FOLDER, title, readContents(graph));

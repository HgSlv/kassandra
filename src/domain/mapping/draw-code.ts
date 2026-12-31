import { CodeDependency, CodeGraph } from './code-graph';
import { Arrow, Box, Drawing, redirectArrows } from './drawing';
import { drawInGroups } from './group-boxes';

/** The mapped folder itself. */
const ROOT_FOLDER = '';

/** What lies directly inside one folder, file or class, by name. */
interface PathContents {
  readonly names: Set<string>;
  readonly dependencies: CodeDependency[];
}

interface Contents {
  readonly byPath: ReadonlyMap<string, PathContents>;
  readonly files: ReadonlySet<string>;
}

type DrawBox = (path: string, label: string, contents: Contents) => Box;

const joinPath = (folder: string, name: string): string => (folder === ROOT_FOLDER ? name : `${folder}/${name}`);

/** Every dependency belongs to one path: the deepest that holds both ends. */
function readContents({ files, symbols, dependencies, barrels }: CodeGraph): Contents {
  const byPath = new Map<string, PathContents>();
  const contentsOf = (path: string): PathContents => {
    const known = byPath.get(path) ?? { names: new Set(), dependencies: [] };
    byPath.set(path, known);
    return known;
  };
  const place = (path: string): void => {
    const parts = path.split('/');
    parts.forEach((name, depth) => contentsOf(parts.slice(0, depth).join('/')).names.add(name));
  };

  files.filter((file) => !barrels.has(file)).forEach(place);
  symbols.forEach(place);
  for (const barrel of barrels) {
    const folder = barrel.split('/').slice(0, -1).join('/');
    if (!byPath.has(folder)) place(barrel);
  }
  for (const { source, target } of dependencies) {
    const [from, to] = [source.split('/'), target.split('/')];
    const depth = from.findIndex((name, index) => name !== to[index]);
    if (depth === -1 || depth >= to.length) continue;
    const sharedPath = from.slice(0, depth).join('/');
    byPath.get(sharedPath)?.dependencies.push({ source: from[depth], target: to[depth] });
  }
  return { byPath, files: new Set(files) };
}

/** The only thing in a path, if that holds something in turn. */
function onlyContainer(path: string, { byPath }: Contents): string | undefined {
  const [onlyName, ...others] = byPath.get(path)?.names ?? [];
  if (onlyName === undefined || others.length > 0) return undefined;
  const onlyPath = joinPath(path, onlyName);
  return byPath.has(onlyPath) ? onlyPath : undefined;
}

/** A file with a single class opens straight into that class. What would show a single box stays closed. */
function drawFileOrSymbol(path: string, label: string, contents: Contents): Box {
  const onlyPath = onlyContainer(path, contents);
  if (onlyPath !== undefined) return drawFileOrSymbol(onlyPath, label, contents);
  const { names } = contents.byPath.get(path) ?? { names: new Set() };
  if (names.size < 2) return { label, isFolder: false };
  return { label, isFolder: false, opens: drawContents(path, label, contents, drawFileOrSymbol) };
}

/** A folder that holds only one folder is joined with it, so that nobody has to click through single boxes. */
function drawFolder(path: string, label: string, contents: Contents): Box {
  const onlyPath = onlyContainer(path, contents);
  if (onlyPath !== undefined && !contents.files.has(onlyPath)) {
    return drawFolder(onlyPath, label + onlyPath.slice(path.length), contents);
  }
  return { label, isFolder: true, opens: drawContents(path, label, contents, drawFileOrFolder) };
}

const drawFileOrFolder: DrawBox = (path, label, contents) =>
  (contents.files.has(path) ? drawFileOrSymbol : drawFolder)(path, label, contents);

function drawContents(path: string, title: string, contents: Contents, drawBox: DrawBox): Drawing {
  const { names, dependencies } = contents.byPath.get(path) ?? { names: [], dependencies: [] };
  const boxByName = new Map([...names].sort().map((name) => [name, drawBox(joinPath(path, name), name, contents)]));
  const arrows = dependencies.flatMap(({ source, target }): Arrow[] => {
    const [from, to] = [boxByName.get(source), boxByName.get(target)];
    return from && to ? [{ from, to, weight: 1 }] : [];
  });
  return drawInGroups({ title, boxes: [...boxByName.values()], arrows: redirectArrows(arrows, (box) => box) });
}

export const drawCode = (graph: CodeGraph, title: string): Drawing =>
  drawContents(ROOT_FOLDER, title, readContents(graph), drawFileOrFolder);

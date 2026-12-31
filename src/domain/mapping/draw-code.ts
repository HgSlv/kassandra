import { CodeDependency, CodeGraph, CodePath } from './code-graph';
import { Arrow, Box, Drawing, redirectArrows } from './drawing';
import { drawInGroups } from './group-boxes';

const MAPPED_FOLDER: CodePath = '';

interface PathContents {
  readonly childNames: Set<string>;
  readonly arrowsBetweenChildren: Arrow<string>[];
}

interface Contents {
  readonly byPath: ReadonlyMap<CodePath, PathContents>;
  readonly files: ReadonlySet<CodePath>;
}

type DrawBox = (path: CodePath, label: string, contents: Contents) => Box;

const joinPath = (parent: CodePath, name: string): CodePath => (parent === MAPPED_FOLDER ? name : `${parent}/${name}`);

const parentOf = (path: CodePath): CodePath => path.split('/').slice(0, -1).join('/');

function addToDeepestSharedPath(byPath: ReadonlyMap<CodePath, PathContents>, dependency: CodeDependency): void {
  const [source, target] = [dependency.source.split('/'), dependency.target.split('/')];
  const sharedDepth = source.findIndex((name, depth) => name !== target[depth]);
  const isOneInsideTheOther = sharedDepth === -1 || sharedDepth >= target.length;
  if (isOneInsideTheOther) return;
  const deepestSharedPath = source.slice(0, sharedDepth).join('/');
  byPath
    .get(deepestSharedPath)
    ?.arrowsBetweenChildren.push({ from: source[sharedDepth], to: target[sharedDepth], dependencyCount: 1 });
}

function readContents({ files, symbols, dependencies, barrels }: CodeGraph): Contents {
  const byPath = new Map<CodePath, PathContents>();
  const contentsOf = (path: CodePath): PathContents => {
    const contents = byPath.get(path) ?? { childNames: new Set(), arrowsBetweenChildren: [] };
    byPath.set(path, contents);
    return contents;
  };
  const place = (path: CodePath): void => {
    const names = path.split('/');
    names.forEach((name, depth) => contentsOf(names.slice(0, depth).join('/')).childNames.add(name));
  };

  files.filter((file) => !barrels.has(file)).forEach(place);
  symbols.forEach(place);
  for (const barrel of barrels) {
    const isFolderEmptyWithoutIt = !byPath.has(parentOf(barrel));
    if (isFolderEmptyWithoutIt) place(barrel);
  }
  for (const dependency of dependencies) addToDeepestSharedPath(byPath, dependency);
  return { byPath, files: new Set(files) };
}

/** Drawn in place of its parent, so that nobody has to click through single boxes. */
function onlyChildWithChildren(path: CodePath, { byPath }: Contents): CodePath | undefined {
  const [onlyName, ...otherNames] = byPath.get(path)?.childNames ?? [];
  if (onlyName === undefined || otherNames.length > 0) return undefined;
  const onlyPath = joinPath(path, onlyName);
  return byPath.has(onlyPath) ? onlyPath : undefined;
}

function drawFileOrSymbol(path: CodePath, label: string, contents: Contents): Box {
  const onlyPath = onlyChildWithChildren(path, contents);
  if (onlyPath !== undefined) return drawFileOrSymbol(onlyPath, label, contents);
  const childCount = contents.byPath.get(path)?.childNames.size ?? 0;
  const wouldShowSeveralBoxes = childCount > 1;
  if (!wouldShowSeveralBoxes) return { label, isFolder: false };
  return { label, isFolder: false, opens: drawContents(path, label, contents, drawFileOrSymbol) };
}

function drawFolder(path: CodePath, label: string, contents: Contents): Box {
  const onlyPath = onlyChildWithChildren(path, contents);
  if (onlyPath !== undefined && !contents.files.has(onlyPath)) {
    const joinedLabel = label + onlyPath.slice(path.length);
    return drawFolder(onlyPath, joinedLabel, contents);
  }
  return { label, isFolder: true, opens: drawContents(path, label, contents, drawFileOrFolder) };
}

const drawFileOrFolder: DrawBox = (path, label, contents) =>
  (contents.files.has(path) ? drawFileOrSymbol : drawFolder)(path, label, contents);

function drawContents(path: CodePath, title: string, contents: Contents, drawBox: DrawBox): Drawing {
  const { childNames, arrowsBetweenChildren } = contents.byPath.get(path) ?? {
    childNames: [],
    arrowsBetweenChildren: []
  };
  const boxByName = new Map(
    [...childNames].sort().map((name) => [name, drawBox(joinPath(path, name), name, contents)])
  );
  return drawInGroups({
    title,
    boxes: [...boxByName.values()],
    arrows: redirectArrows(arrowsBetweenChildren, (name) => boxByName.get(name))
  });
}

export const drawCode = (graph: CodeGraph, title: string): Drawing =>
  drawContents(MAPPED_FOLDER, title, readContents(graph), drawFileOrFolder);

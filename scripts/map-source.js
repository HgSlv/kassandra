// Maps the imports between the files of src/ as linked Mermaid diagrams, one per folder, in docs/architecture.
// Usage: npm run map
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const repoDir = path.join(__dirname, '..');
const srcDir = path.join(repoDir, 'src');
const outDir = path.join(repoDir, 'docs', 'architecture');
const ROOT_NAME = 'kassandra';
/** People can only hold a few models in mind at a time, so a folder that outgrows this needs grouping. */
const MAX_BOXES_PER_DIAGRAM = 7;

const files = fs
  .readdirSync(srcDir, { recursive: true })
  .filter((file) => file.endsWith('.ts'))
  .map((file) => path.join(srcDir, file))
  .sort();
const sources = new Map(files.map((file) => [file, fs.readFileSync(file, 'utf8')]));

/** An index file that only re-exports; it is left out of its own folder's diagram. */
const isBarrel = (file) =>
  path.basename(file) === 'index.ts' &&
  ts
    .createSourceFile(file, sources.get(file), ts.ScriptTarget.Latest)
    .statements.every((statement) => ts.isExportDeclaration(statement) && statement.moduleSpecifier);
const barrels = new Set(files.filter(isBarrel));

const { config } = ts.readConfigFile(path.join(repoDir, 'tsconfig.json'), ts.sys.readFile);
const { options } = ts.parseJsonConfigFileContent(config, ts.sys, repoDir);

const imports = [];
for (const [file, text] of sources) {
  for (const { fileName: specifier } of ts.preProcessFile(text).importedFiles) {
    if (!specifier.startsWith('.')) continue;
    const resolved = ts.resolveModuleName(specifier, file, options, ts.sys).resolvedModule?.resolvedFileName;
    const target = resolved && path.resolve(resolved);
    if (!sources.has(target)) throw new Error(`${path.relative(repoDir, file)}: cannot resolve "${specifier}"`);
    imports.push([file, target]);
  }
}

const diagramName = (folder) => path.relative(srcDir, folder).split(path.sep).join('-') || ROOT_NAME;

/** The file or subfolder of `folder` that holds `file`, or null when it is elsewhere or is the folder's barrel. */
const childOf = (folder, file) => {
  if (!file.startsWith(folder + path.sep) || (barrels.has(file) && path.dirname(file) === folder)) return null;
  return path.relative(folder, file).split(path.sep)[0];
};

const foldersAbove = (file) => {
  const folders = [];
  for (let folder = path.dirname(file); folder.startsWith(srcDir); folder = path.dirname(folder)) folders.push(folder);
  return folders;
};
const folders = [...new Set(files.flatMap(foldersAbove))].sort();

fs.mkdirSync(outDir, { recursive: true });
for (const file of fs.readdirSync(outDir)) {
  if (file.endsWith('.mmd')) fs.rmSync(path.join(outDir, file));
}

const links = [];
const crowdedFolders = [];
for (const folder of folders) {
  const diagram = diagramName(folder);
  const children = [...new Set(files.map((file) => childOf(folder, file)).filter(Boolean))].sort();
  if (children.length > MAX_BOXES_PER_DIAGRAM) {
    crowdedFolders.push(`${path.relative(repoDir, folder)} has ${children.length} boxes`);
  }
  const arrows = new Set();
  for (const [from, to] of imports) {
    const [source, target] = [childOf(folder, from), childOf(folder, to)];
    if (source && target && source !== target) {
      arrows.add(`  n${children.indexOf(source)} --> n${children.indexOf(target)}`);
    }
  }
  const boxes = children.map((child, index) => `  n${index}["${child}"]`);
  fs.writeFileSync(
    path.join(outDir, `${diagram}.mmd`),
    ['flowchart TD', ...boxes, ...[...arrows].sort(), ''].join('\n')
  );

  for (const child of children) {
    const childFolder = path.join(folder, child);
    if (folders.includes(childFolder)) links.push({ diagram, node: child, target: diagramName(childFolder) });
  }
}
fs.writeFileSync(path.join(outDir, 'kassandra.json'), `${JSON.stringify({ links }, null, 2)}\n`);

console.log(`Mapped ${files.length} files and ${imports.length} imports into ${folders.length} diagrams.`);
if (crowdedFolders.length > 0) {
  console.error(
    `More than ${MAX_BOXES_PER_DIAGRAM} boxes in one diagram; group the files: ${crowdedFolders.join(', ')}`
  );
  process.exitCode = 1;
}

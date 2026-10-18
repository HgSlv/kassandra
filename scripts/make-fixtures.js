const fs = require('fs');
const path = require('path');
const { parseDiagrams, compileFractalSvg } = require('../dist/utils/compiler.js');

async function main() {
  const root = path.join(__dirname, '..', 'test', 'fixtures');
  const sets = JSON.parse(fs.readFileSync(path.join(root, 'sets.json'), 'utf8'));
  fs.mkdirSync(path.join(root, 'expected'), { recursive: true });
  for (const [setName, { root: rootName, order }] of Object.entries(sets)) {
    const paths = order.map((n) => path.join(root, 'rendered', setName, `${n}.svg`));
    const diagrams = await parseDiagrams(paths);
    const { svg } = compileFractalSvg(diagrams, rootName);
    fs.writeFileSync(path.join(root, 'expected', `${setName}.svg`), svg);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

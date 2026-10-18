const fs = require('fs');
const path = require('path');
const { BuildPresentation } = require('../dist/application');
const { CheerioSvgParser, SvgPresentationEmitter } = require('../dist/infrastructure');

const fixturesDir = path.join(__dirname, '..', 'test', 'fixtures');

class ListedDiagrams {
  constructor(order) {
    this.order = order;
  }

  async listDiagrams() {
    return this.order.map((name) => ({ name, path: `${name}.mmd` }));
  }
}

class CommittedRenders {
  constructor(setName) {
    this.setName = setName;
  }

  async render(entries) {
    return entries.map((entry) => path.join(fixturesDir, 'rendered', this.setName, `${entry.name}.svg`));
  }
}

class CapturingWriter {
  async write(_outputPath, svg) {
    this.svg = svg;
  }
}

async function main() {
  const sets = JSON.parse(fs.readFileSync(path.join(fixturesDir, 'sets.json'), 'utf8'));
  fs.mkdirSync(path.join(fixturesDir, 'expected'), { recursive: true });
  for (const [setName, { root, order }] of Object.entries(sets)) {
    const writer = new CapturingWriter();
    await new BuildPresentation({
      source: new ListedDiagrams(order),
      renderer: new CommittedRenders(setName),
      parser: new CheerioSvgParser(),
      emitter: new SvgPresentationEmitter(),
      writer
    }).execute({ rootName: root, outputPath: `${setName}.svg` });
    fs.writeFileSync(path.join(fixturesDir, 'expected', `${setName}.svg`), writer.svg);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

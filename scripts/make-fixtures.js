const fs = require('fs');
const path = require('path');
const { BuildPresentation } = require('../dist/application');
const { CheerioSvgParser, FsLinkManifestSource, SvgPresentationEmitter } = require('../dist/infrastructure');

const repoRoot = path.join(__dirname, '..');
const fixturesDir = path.join(repoRoot, 'test', 'fixtures');
/** Diagram directories whose kassandra.json declares each set's explicit links. */
const sourceDirs = {
  'test-diagrams': path.join(repoRoot, 'test-diagrams'),
  'c4-banking': path.join(repoRoot, 'test-diagrams-c4')
};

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
    return {
      svgPaths: entries.map((entry) => path.join(fixturesDir, 'rendered', this.setName, `${entry.name}.svg`)),
      failures: []
    };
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
      linkManifest: new FsLinkManifestSource(sourceDirs[setName]),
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

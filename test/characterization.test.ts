import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { BuildPresentation, DiagramEntry, DiagramRenderer, PresentationWriter } from '../src/application';
import { CheerioSvgParser, FsDiagramSource, FsLinkManifestSource, SvgPresentationEmitter } from '../src/infrastructure';

interface DiagramSet {
  root: string;
  order: string[];
}

const repoRoot = path.resolve(process.cwd());
const fixturesDir = path.join(repoRoot, 'test', 'fixtures');
const diagramSets: Record<string, DiagramSet> = JSON.parse(
  fs.readFileSync(path.join(fixturesDir, 'sets.json'), 'utf8')
);
const sourceDirs: Record<string, string> = {
  'test-diagrams': path.join(repoRoot, 'test-diagrams'),
  'kassandra-c4': path.join(repoRoot, '.kassandra-c4')
};

/** Stands in for mermaid-cli: returns the committed renders of each listed diagram, in listing order. */
class CommittedRenders implements DiagramRenderer {
  constructor(private readonly setName: string) {}

  async render(entries: readonly DiagramEntry[]): Promise<string[]> {
    return entries.map((entry) => path.join(fixturesDir, 'rendered', this.setName, `${entry.name}.svg`));
  }
}

class CapturingWriter implements PresentationWriter {
  svg: string | undefined;

  async write(_outputPath: string, svg: string): Promise<void> {
    this.svg = svg;
  }
}

describe('fractal svg compiler characterization', () => {
  for (const [setName, diagramSet] of Object.entries(diagramSets)) {
    it(`compiles ${setName} identically to the committed oracle`, async () => {
      const expectedSvg = fs.readFileSync(path.join(fixturesDir, 'expected', `${setName}.svg`), 'utf8');
      const writer = new CapturingWriter();

      await new BuildPresentation({
        source: new FsDiagramSource(sourceDirs[setName]),
        linkManifest: new FsLinkManifestSource(sourceDirs[setName]),
        renderer: new CommittedRenders(setName),
        parser: new CheerioSvgParser(),
        emitter: new SvgPresentationEmitter(),
        writer
      }).execute({ rootName: diagramSet.root, outputPath: `${setName}.svg` });

      assert.equal(writer.svg, expectedSvg);
    });
  }
});

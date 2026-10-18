import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { BuildPresentation, DiagramEntry, DiagramRenderer, PresentationWriter } from '../src/application';
import { toDiagramTargetId } from '../src/domain';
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

async function compile(setName: string, diagramSet: DiagramSet): Promise<string> {
  const writer = new CapturingWriter();
  await new BuildPresentation({
    source: new FsDiagramSource(sourceDirs[setName]),
    linkManifest: new FsLinkManifestSource(sourceDirs[setName]),
    renderer: new CommittedRenders(setName),
    parser: new CheerioSvgParser(),
    emitter: new SvgPresentationEmitter(),
    writer
  }).execute({ rootName: diagramSet.root, outputPath: `${setName}.svg` });
  assert.ok(writer.svg !== undefined, 'nothing was written');
  return writer.svg;
}

describe('fractal svg compiler characterization', () => {
  for (const [setName, diagramSet] of Object.entries(diagramSets)) {
    it(`compiles ${setName} identically to the committed oracle`, async () => {
      const expectedSvg = fs.readFileSync(path.join(fixturesDir, 'expected', `${setName}.svg`), 'utf8');
      assert.equal(await compile(setName, diagramSet), expectedSvg);
    });
  }
});

describe('presentation svg design space', () => {
  for (const [setName, diagramSet] of Object.entries(diagramSets)) {
    it(`declares the design space as the viewBox of ${setName} and uses no window units`, async () => {
      const svg = await compile(setName, diagramSet);
      const rootTag = svg.slice(0, svg.indexOf('>') + 1);
      assert.match(rootTag, /id="master-svg"/);
      assert.match(rootTag, / viewBox="0 0 1200 800"/);
      assert.match(rootTag, / preserveAspectRatio="xMidYMid meet"/);
      assert.match(rootTag, / width="100%" height="100%"/);

      // Embedded images are base64 data URIs whose payload may spell "vw" or "vh" by chance.
      const withoutDataUris = svg.replace(/data:[^"')]*/g, '');
      for (const forbidden of ['vw', 'vh', 'calc(']) {
        assert.ok(!withoutDataUris.includes(forbidden), `${setName} contains "${forbidden}"`);
      }
    });
  }
});

describe('presentation svg overlays and reset button', () => {
  const occurrences = (text: string, needle: string): number => text.split(needle).length - 1;

  for (const [setName, diagramSet] of Object.entries(diagramSets)) {
    it(`emits ${setName} with one overlay per non-root diagram and one Reset View anchor`, async () => {
      const svg = await compile(setName, diagramSet);
      const nonRootIds = diagramSet.order.filter((name) => name !== diagramSet.root).map(toDiagramTargetId);
      for (const targetId of nonRootIds) {
        assert.equal(occurrences(svg, `id="overlay-${targetId}"`), 1, `overlay-${targetId}`);
      }
      assert.equal(occurrences(svg, 'id="overlay-'), nonRootIds.length);
      assert.equal(occurrences(svg, '<a href="#">'), 1);
    });
  }
});

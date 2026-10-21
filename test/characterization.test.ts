import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { BuildPresentation, DiagramEntry, DiagramRenderer, PresentationWriter } from '../src/application';
import { Link, PresentationPlan, toDiagramTargetId } from '../src/domain';
import {
  CheerioParsedDiagrams,
  CheerioSvgParser,
  FsDiagramSource,
  FsLinkManifestSource,
  SvgPresentationEmitter
} from '../src/infrastructure';

interface DiagramSet {
  root: string;
  order: string[];
}

const repoRoot = path.resolve(process.cwd());
const fixturesDir = path.join(repoRoot, 'test', 'fixtures');
const diagramSets = JSON.parse(fs.readFileSync(path.join(fixturesDir, 'sets.json'), 'utf8')) as Record<
  string,
  DiagramSet
>;
const sourceDirs: Record<string, string> = {
  'test-diagrams': path.join(repoRoot, 'test-diagrams'),
  'kassandra-c4': path.join(repoRoot, '.kassandra-c4')
};

/** Stands in for mermaid-cli: returns the committed renders of each listed diagram, in listing order. */
class CommittedRenders implements DiagramRenderer {
  constructor(private readonly setName: string) {}

  render(entries: readonly DiagramEntry[]): Promise<string[]> {
    return Promise.resolve(
      entries.map((entry) => path.join(fixturesDir, 'rendered', this.setName, `${entry.name}.svg`))
    );
  }
}

class CapturingWriter implements PresentationWriter {
  svg: string | undefined;

  write(_outputPath: string, svg: string): Promise<void> {
    this.svg = svg;
    return Promise.resolve();
  }
}

/** Records the plan's links on their way to the real emitter. */
class LinkRecordingEmitter extends SvgPresentationEmitter {
  links: readonly Link[] = [];

  emit(parsed: CheerioParsedDiagrams, plan: PresentationPlan): string {
    this.links = plan.links;
    return super.emit(parsed, plan);
  }
}

async function compileWithLinks(
  setName: string,
  diagramSet: DiagramSet
): Promise<{ svg: string; links: readonly Link[] }> {
  const writer = new CapturingWriter();
  const emitter = new LinkRecordingEmitter();
  await new BuildPresentation({
    source: new FsDiagramSource(sourceDirs[setName]),
    linkManifest: new FsLinkManifestSource(sourceDirs[setName]),
    renderer: new CommittedRenders(setName),
    parser: new CheerioSvgParser(),
    emitter,
    writer
  }).execute({ rootName: diagramSet.root, outputPath: `${setName}.svg` });
  assert.ok(writer.svg !== undefined, 'nothing was written');
  return { svg: writer.svg, links: emitter.links };
}

async function compile(setName: string, diagramSet: DiagramSet): Promise<string> {
  return (await compileWithLinks(setName, diagramSet)).svg;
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

describe('presentation svg nesting and reset button', () => {
  const occurrences = (text: string, needle: string): number => text.split(needle).length - 1;

  /** How many copies of each diagram the output holds: one of the root, and per link, one per copy of its parent. */
  const copiesPerDiagram = (root: string, links: readonly Link[]): Map<string, number> => {
    const copies = new Map<string, number>([[root, 1]]);
    const copiesOf = (name: string): number => {
      if (!copies.has(name)) {
        copies.set(name, 0);
        let total = 0;
        for (const link of links) if (link.childName === name) total += copiesOf(link.parentName);
        copies.set(name, total);
      }
      const count = copies.get(name);
      assert.ok(count !== undefined);
      return count;
    };
    for (const link of links) copiesOf(link.childName);
    return copies;
  };

  for (const [setName, diagramSet] of Object.entries(diagramSets)) {
    it(`emits ${setName} without overlays, one wrapper per nested copy and one Reset View anchor`, async () => {
      const { svg, links } = await compileWithLinks(setName, diagramSet);
      assert.equal(occurrences(svg, 'fullscreen-diagram'), 0);
      assert.equal(occurrences(svg, 'overlay-'), 0);
      assert.equal(occurrences(svg, '<script'), 0);
      assert.equal(occurrences(svg, '<a href="#">'), 1);

      const copies = copiesPerDiagram(diagramSet.root, links);
      for (const name of diagramSet.order.filter((diagram) => diagram !== diagramSet.root)) {
        const targetId = toDiagramTargetId(name);
        const expected = copies.get(name) ?? 0;
        assert.ok(expected > 0, `${name} is linked`);
        assert.equal(occurrences(svg, `id="${targetId}"`), expected, targetId);
        assert.equal(occurrences(svg, `<g id="${targetId}" class="child-diagram"`), expected, `${targetId} wrappers`);
      }
    });
  }
});

describe('presentation svg child reveal css', () => {
  interface CssRule {
    selectors: string[];
    declarations: string;
  }

  /** The master stylesheet, the first `<style>` of the output (diagram styles follow inside the camera), as flat rules. */
  const masterRules = (svg: string): { css: string; rules: CssRule[] } => {
    const css = svg.slice(svg.indexOf('<style>') + '<style>'.length, svg.indexOf('</style>'));
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({
      selectors: match[1].split(',').map((selector) => selector.trim()),
      declarations: match[2]
    }));
    return { css, rules };
  };

  for (const [setName, diagramSet] of Object.entries(diagramSets)) {
    it(`hides ${setName} children until they hold the target, and keeps hidden links inert`, async () => {
      const svg = await compile(setName, diagramSet);
      const { css, rules } = masterRules(svg);
      const ruleFor = (selector: string) => rules.find((rule) => rule.selectors.includes(selector));

      assert.match(ruleFor('.child-diagram')?.declarations ?? '', /opacity: 0;/, 'children are hidden by default');
      const reveal = ruleFor('.child-diagram:has(:target)');
      assert.ok(reveal, 'a rule reveals the child holding the target');
      assert.ok(reveal.selectors.includes('.child-diagram:target'), 'the same rule reveals the target itself');
      assert.match(reveal.declarations, /opacity: 1;/);

      for (const rule of rules.filter((candidate) => /pointer-events:\s*all/.test(candidate.declarations))) {
        for (const selector of rule.selectors) {
          assert.ok(selector.includes(':target'), `"${selector}" makes links clickable whatever the target`);
        }
      }
      assert.match(
        ruleFor('.child-diagram:not(:target):not(:has(:target)) a')?.declarations ?? '',
        /pointer-events: none;/,
        'links inside a hidden child stay inert under a revealed one'
      );

      assert.ok(!svg.includes('<script'), `${setName} contains a script`);
      for (const forbidden of [/[0-9]\s*vw/, /[0-9]\s*vh/, /calc\(/]) {
        assert.doesNotMatch(css, forbidden);
      }
    });
  }
});

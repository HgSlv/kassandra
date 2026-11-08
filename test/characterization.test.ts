import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { BuildPresentation, DiagramEntry, DiagramRenderer, PresentationWriter, RenderResult } from '../src/application';
import {
  CHROME_BAND_HEIGHT,
  DESIGN_VIEWPORT,
  Link,
  MAX_ROOT_ZOOM,
  PresentationPlan,
  toDiagramTargetId
} from '../src/domain';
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

  render(entries: readonly DiagramEntry[]): Promise<RenderResult> {
    return Promise.resolve({
      svgPaths: entries.map((entry) => path.join(fixturesDir, 'rendered', this.setName, `${entry.name}.svg`)),
      failures: []
    });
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

describe('presentation svg chrome band and navigation pill', () => {
  for (const [setName, diagramSet] of Object.entries(diagramSets)) {
    it(`centres the pill of ${setName} in the band and fits the root view below it`, async () => {
      const svg = await compile(setName, diagramSet);
      const pill = svg.match(
        /<g class="nav-title nav-title-0[^"]*">(?:<title>[^<]*<\/title>)?<rect x="[\d.]+" y="([\d.]+)" width="[\d.]+" height="([\d.]+)"/
      );
      assert.ok(pill, 'the first pill is in the output');
      const [pillY, pillHeight] = [Number(pill[1]), Number(pill[2])];
      assert.equal(pillY + pillHeight + pillY, CHROME_BAND_HEIGHT, 'the pill is centred in the chrome band');

      const rootId = toDiagramTargetId(diagramSet.root);
      const viewBox = svg.match(new RegExp(`<svg id="${rootId}"[^>]*? viewBox="([^"]+)"`));
      const camera = svg.match(/#camera \{[^}]*transform: translate\(([-\d.e]+)px, ([-\d.e]+)px\) scale\(([-\d.e]+)\)/);
      assert.ok(viewBox && camera, 'the root viewBox and the root camera are in the output');
      const [, , width, height] = viewBox[1].split(' ').map(Number);
      const [left, top, scale] = camera.slice(1).map(Number);
      // The root <svg> draws its viewBox origin at the world origin.
      assert.ok(top >= CHROME_BAND_HEIGHT - 1e-6, `the root view starts at ${top}, below the band`);
      assert.ok(top + scale * height <= DESIGN_VIEWPORT.height + 1e-6, 'the root view ends inside the design space');
      assert.ok(left >= 0 && left + scale * width <= DESIGN_VIEWPORT.width + 1e-6, 'the root view fits the width');
      const fill = Math.max(
        (scale * width) / DESIGN_VIEWPORT.width,
        (scale * height) / (DESIGN_VIEWPORT.height - CHROME_BAND_HEIGHT)
      );
      assert.ok(scale === MAX_ROOT_ZOOM || fill > 0.9, `the root fills ${fill} of the view along its limiting side`);
    });
  }

  it('draws the pill at least 44px high from 320px wide in windows no wider than tall', async () => {
    const svg = await compile('test-diagrams', diagramSets['test-diagrams']);
    const tiers = [
      ...svg.matchAll(
        /@media \(max-aspect-ratio: 1\/1\) and (?:\(min-width: (\d+)px\) and )?\(max-width: (\d+)px\) \{ [^{]*\{ transform: translateY\(([-\d.]+)px\) scale\(([\d.]+)\); \}/g
      )
    ].map(([, min, max, lift, k]) => ({ min: Number(min ?? 320), max: Number(max), lift: Number(lift), k: Number(k) }));
    assert.ok(tiers.length > 0, 'the stylesheet has width tiers');
    for (const { min, max, lift, k } of tiers) {
      const pillHeight = (40 * k * min) / DESIGN_VIEWPORT.width;
      assert.ok(pillHeight >= 44, `${min}px wide: pill ${pillHeight}px high`);
      assert.ok((15 * k * min) / DESIGN_VIEWPORT.width >= 14, `${min}px wide: text under 14px`);
      assert.ok(lift < 0 && Math.abs(lift) > 54 * k, `${max}px wide: the pill is lifted above the design space`);
    }
    const phone = tiers.find(({ min, max }) => min <= 390 && 390 <= max);
    assert.ok(phone, 'a tier covers 390px');
  });
});

describe('presentation svg child reveal css', () => {
  interface CssRule {
    selectors: string[];
    declarations: string;
  }

  /** The master stylesheet, the first `<style>` of the output (diagram styles follow inside the camera), as flat rules. */
  const masterRules = (svg: string): { css: string; rules: CssRule[] } => {
    const css = svg
      .slice(svg.indexOf('<style>') + '<style>'.length, svg.indexOf('</style>'))
      .replaceAll('&gt;', '>')
      .replaceAll('&quot;', '"');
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

      const hideSelector = '#master-svg:has(.child-diagram:target) .child-diagram:has(:target) > :not(.child-diagram)';
      const hide = ruleFor(hideSelector);
      assert.ok(hide, 'a rule hides the own content of a diagram that holds the target');
      assert.ok(
        hide.selectors.includes('#master-svg:has(.child-diagram:target) .diagram-group > :not(.child-diagram)')
      );
      assert.match(hide.declarations, /opacity: 0;/);
      assert.match(hide.declarations, /visibility: hidden;/, 'so its links leave the Tab order');
      assert.match(hide.declarations, /visibility 0s linear 1s/, 'once the camera has arrived');
      const reduced = css.slice(css.indexOf('prefers-reduced-motion'));
      assert.ok(reduced.includes(hideSelector), 'the hiding does not animate for reduced motion');

      assert.ok(!svg.includes('<script'), `${setName} contains a script`);
      for (const forbidden of [/[0-9]\s*vw/, /[0-9]\s*vh/, /calc\(/]) {
        assert.doesNotMatch(css, forbidden);
      }
    });
  }
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  NAV_BAND_HEIGHT,
  DESIGN_VIEWPORT,
  Link,
  MAX_ROOT_ZOOM,
  PORTRAIT_FIT_AREA,
  PORTRAIT_NAV_TOP,
  toDiagramTargetId
} from '../src/domain';
import { buildFixtureSet, fixtureSets } from './fixture-sets';

describe('presentation svg characterization', () => {
  for (const [setName, { expectedPath }] of Object.entries(fixtureSets)) {
    it(`compiles ${setName} identically to the committed oracle`, async () => {
      const expectedSvg = fs.readFileSync(expectedPath, 'utf8');
      assert.equal((await buildFixtureSet(setName)).svg, expectedSvg);
    });
  }
});

describe('presentation svg design space', () => {
  for (const setName of Object.keys(fixtureSets)) {
    it(`declares the design space as the viewBox of ${setName} and uses no window units`, async () => {
      const { svg } = await buildFixtureSet(setName);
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

  /** The root once, and each linked diagram once per copy of its parent. */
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

  for (const [setName, { root, order }] of Object.entries(fixtureSets)) {
    it(`emits ${setName} without scripts, one wrapper per nested copy and one Reset View anchor`, async () => {
      const {
        svg,
        plan: { links }
      } = await buildFixtureSet(setName);
      assert.equal(occurrences(svg, '<script'), 0);
      assert.equal(occurrences(svg, '<a href="#">'), 1);

      const copies = copiesPerDiagram(root, links);
      for (const name of order.filter((diagram) => diagram !== root)) {
        const targetId = toDiagramTargetId(name);
        const expected = copies.get(name) ?? 0;
        assert.ok(expected > 0, `${name} is linked`);
        assert.equal(occurrences(svg, `id="${targetId}"`), expected, targetId);
        const wrappers = svg.match(new RegExp(`<g id="${targetId}" class="child-diagram[ "]`, 'g')) ?? [];
        assert.equal(wrappers.length, expected, `${targetId} wrappers`);
      }
    });
  }
});

describe('presentation svg nav band and navigation pill', () => {
  for (const [setName, { root }] of Object.entries(fixtureSets)) {
    it(`centres the pill of ${setName} in the band and fits the root view below it`, async () => {
      const { svg } = await buildFixtureSet(setName);
      const pill = svg.match(
        /<g class="nav-title nav-title-0[^"]*">(?:<title>[^<]*<\/title>)?<rect x="[\d.]+" y="([\d.]+)" width="[\d.]+" height="([\d.]+)"/
      );
      assert.ok(pill, 'the first pill is in the output');
      const [pillY, pillHeight] = [Number(pill[1]), Number(pill[2])];
      assert.equal(pillY + pillHeight + pillY, NAV_BAND_HEIGHT, 'the pill is centred in the nav band');

      const rootId = toDiagramTargetId(root);
      const viewBox = svg.match(new RegExp(`<svg id="${rootId}"[^>]*? viewBox="([^"]+)"`));
      const camera = svg.match(/#camera \{[^}]*transform: translate\(([-\d.e]+)px, ([-\d.e]+)px\) scale\(([-\d.e]+)\)/);
      assert.ok(viewBox && camera, 'the root viewBox and the root camera are in the output');
      const [, , width, height] = viewBox[1].split(' ').map(Number);
      const [left, top, scale] = camera.slice(1).map(Number);
      // The root <svg> draws its viewBox origin at the world origin.
      assert.ok(top >= NAV_BAND_HEIGHT - 1e-6, `the root view starts at ${top}, below the band`);
      assert.ok(top + scale * height <= DESIGN_VIEWPORT.height + 1e-6, 'the root view ends inside the design space');
      assert.ok(left >= 0 && left + scale * width <= DESIGN_VIEWPORT.width + 1e-6, 'the root view fits the width');
      const fill = Math.max(
        (scale * width) / DESIGN_VIEWPORT.width,
        (scale * height) / (DESIGN_VIEWPORT.height - NAV_BAND_HEIGHT)
      );
      assert.ok(scale === MAX_ROOT_ZOOM || fill > 0.9, `the root fills ${fill} of the view along its limiting side`);
    });
  }

  it('draws the pill at least 44px high, within its band, from 320px wide in windows no wider than tall', async () => {
    const { svg } = await buildFixtureSet('test-diagrams');
    const NARROWEST_WINDOW_PX = 320;
    const PILL = { height: 40, fontSize: 15, bottom: 54 };
    const tiers = [
      ...svg.matchAll(
        /@media \(max-aspect-ratio: 1\/1\) and (?:\(min-width: (\d+)px\) and )?\(max-width: (\d+)px\) \{ [^{]*\{ transform: translateY\(var\(--nav-top, ([-\d.]+)px\)\) scale\(([\d.]+)\); \}/g
      )
    ].map(([, minWidth, maxWidth, lift, portraitScale]) => ({
      minWidth: Number(minWidth ?? NARROWEST_WINDOW_PX),
      maxWidth: Number(maxWidth),
      lift: Number(lift),
      portraitScale: Number(portraitScale)
    }));
    assert.ok(tiers.length > 0, 'the stylesheet has width tiers');
    for (const { minWidth, maxWidth, lift, portraitScale } of tiers) {
      const screenPxPerPillUnit = (portraitScale * minWidth) / DESIGN_VIEWPORT.width;
      const pillHeight = PILL.height * screenPxPerPillUnit;
      assert.ok(pillHeight >= 44, `${minWidth}px wide: pill ${pillHeight}px high`);
      assert.ok(PILL.fontSize * screenPxPerPillUnit >= 14, `${minWidth}px wide: text under 14px`);
      assert.ok(lift < -PILL.bottom * portraitScale, `${maxWidth}px wide: the pill is lifted above the design space`);
      const portraitPillBottom = PORTRAIT_NAV_TOP + PILL.bottom * portraitScale;
      assert.ok(portraitPillBottom < PORTRAIT_FIT_AREA.y, `${maxWidth}px wide: the pill fits its band`);
    }
    const phoneWidth = 390;
    const coversPhone = tiers.some(({ minWidth, maxWidth }) => minWidth <= phoneWidth && phoneWidth <= maxWidth);
    assert.ok(coversPhone, `a tier covers ${phoneWidth}px`);
  });
});

describe('presentation svg child reveal css', () => {
  interface CssRule {
    selectors: string[];
    declarations: string;
  }

  /** The first `<style>` is the presentation's own; those of the diagrams follow inside the camera. */
  const presentationRules = (svg: string): { css: string; rules: CssRule[] } => {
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

  for (const setName of Object.keys(fixtureSets)) {
    it(`hides ${setName} children until they hold the target, and keeps hidden links inert`, async () => {
      const { svg } = await buildFixtureSet(setName);
      const { css, rules } = presentationRules(svg);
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
    });
  }
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildFromRenders, labelledBox, svgOf } from './hand-written-renders';

describe('SvgPresentationEmitter', () => {
  it('escapes a diagram name that holds markup wherever it writes the name', async () => {
    const { svg } = await buildFromRenders(
      {
        'r&<d>': svgOf(400, 100, labelledBox('a&b<c>', 0, 0)),
        'a&b<c>': svgOf(100, 100, labelledBox('leaf', 0, 0))
      },
      { rootName: 'r&<d>' }
    );

    assert.match(svg, /^<svg [^>]*><title>[^<]*r&amp;&lt;d&gt;[^<]*<\/title>/);
    assert.ok(svg.includes('<title>Open a&amp;b&lt;c&gt; diagram</title>'));
    assert.ok(svg.includes('<tspan class="crumb-current">a&amp;b&lt;c&gt;</tspan>'));
    assert.doesNotMatch(svg, /<[cd]>/);
    assert.ok(!svg.includes('&amp;amp;') && !svg.includes('&amp;lt;'));
  });

  describe('with the style that Mermaid repeats in every diagram', () => {
    const styled = (id: string, label: string, colour: string): string =>
      `<svg xmlns="http://www.w3.org/2000/svg" id="${id}" viewBox="0 0 150 65">` +
      `<style>#${id}{fill:${colour};}#${id} .node rect{filter:url(#${id}-shadow);}</style>` +
      `<defs><filter id="${id}-shadow"/></defs>${labelledBox(label, 0, 0)}</svg>`;
    const stylesIn = (svg: string): string[] =>
      Array.from(svg.matchAll(/<style>(.*?)<\/style>/gs), ([, css]) => css).filter(
        (css) => !css.includes('#master-svg')
      );

    it('writes it once for all diagrams, still pointing at an id that exists', async () => {
      const { svg } = await buildFromRenders(
        { main: styled('my-svg', 'child', 'red'), child: styled('my-svg', 'leaf', 'red') },
        { rootName: 'main' }
      );

      const styles = stylesIn(svg);
      assert.equal(styles.length, 1);
      assert.match(styles[0], /^#camera\{fill:red;\}#camera \.node rect\{/);
      const [, shadowId] = /url\(#([^)]+)\)/.exec(styles[0]) ?? [];
      assert.ok(svg.includes(`<filter id="${shadowId}"/>`), `${shadowId} does not exist`);
    });

    it('points at ids in the root, as an unlinked diagram may be missing from the file', async () => {
      const { svg } = await buildFromRenders(
        {
          alone: styled('my-svg', 'x', 'red'),
          main: styled('my-svg', 'child', 'red'),
          child: styled('my-svg', 'leaf', 'red')
        },
        { rootName: 'main', failing: { 'kassandra-overview': 'no overview' } }
      );
      assert.ok(!svg.includes('diagram-alone'));
      assert.match(stylesIn(svg)[0], /url\(#diagram-main_shadow\)/);
    });

    it('leaves styles that differ in their own diagrams', async () => {
      const { svg } = await buildFromRenders(
        { main: styled('my-svg', 'child', 'red'), child: styled('my-svg', 'leaf', 'blue') },
        { rootName: 'main' }
      );
      assert.deepEqual(
        stylesIn(svg).map((css) => css.slice(0, css.indexOf('}') + 1)),
        ['#diagram-main{fill:red;}', '#diagram-child{fill:blue;}']
      );
    });
  });
});

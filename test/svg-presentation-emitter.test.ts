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
});

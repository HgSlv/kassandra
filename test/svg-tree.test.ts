import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseSvg, serializeSvg } from '../src/adapters/parsing/svg-tree';

describe('svg-tree', () => {
  it('keeps escaped markup escaped, also in a style inside a label', () => {
    const svg =
      '<svg><foreignObject><style>&lt;img onerror="x"/&gt;</style><p title="&quot;&lt;b&gt;">&lt;b&gt;</p></foreignObject></svg>';
    const written = serializeSvg(parseSvg(svg));
    assert.doesNotMatch(written, /<img|<b>/);
    assert.equal(written, svg.replace('"x"', '&quot;x&quot;'));
  });

  it('drops comments and processing instructions', () => {
    assert.equal(serializeSvg(parseSvg('<?xml version="1.0"?><svg><!-- a --><?x b?><g/></svg>')), '<svg><g/></svg>');
  });
});

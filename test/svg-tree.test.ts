import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseElement, serializeElement } from '../src/adapters/parsing/svg-tree';

describe('svg-tree', () => {
  it('keeps escaped markup escaped, also in a style inside a label', () => {
    const svg =
      '<svg><foreignObject><style>&lt;img onerror="x"/&gt;</style><p title="&quot;&lt;b&gt;">&lt;b&gt;</p></foreignObject></svg>';
    assert.equal(serializeElement(parseElement(svg)), svg.replace('"x"', '&quot;x&quot;'));
  });

  it('drops comments and processing instructions', () => {
    assert.equal(
      serializeElement(parseElement('<?xml version="1.0"?><svg><!-- a --><?x b?><g/></svg>')),
      '<svg><g/></svg>'
    );
  });
});

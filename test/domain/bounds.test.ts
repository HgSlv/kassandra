import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Bounds, NODE_FRAME_SHAPE_RULES, ShapeData } from '../../src/domain';

const shape = (tag: string, attributes: Record<string, string>): ShapeData => ({ tag, attributes });

describe('Bounds.fromShape', () => {
  it('reads a rect from x, y, width and height', () => {
    assert.deepEqual(Bounds.fromShape(shape('rect', { x: '10', y: '-5', width: '40', height: '20' })), {
      x: 10,
      y: -5,
      width: 40,
      height: 20
    });
  });

  it('defaults missing rect attributes to 0', () => {
    assert.deepEqual(Bounds.fromShape(shape('rect', { width: '8' })), { x: 0, y: 0, width: 8, height: 0 });
  });

  it('reads a circle around its center', () => {
    assert.deepEqual(Bounds.fromShape(shape('circle', { cx: '50', cy: '30', r: '10' })), {
      x: 40,
      y: 20,
      width: 20,
      height: 20
    });
  });

  it('reads an ellipse around its center', () => {
    assert.deepEqual(Bounds.fromShape(shape('ellipse', { cx: '0', cy: '0', rx: '30', ry: '10' })), {
      x: -30,
      y: -10,
      width: 60,
      height: 20
    });
  });

  it('encloses polygon points', () => {
    assert.deepEqual(Bounds.fromShape(shape('polygon', { points: '57.5,0 115,-57.5 57.5,-115 0,-57.5' })), {
      x: 0,
      y: -115,
      width: 115,
      height: 115
    });
  });

  it('returns null for a polygon without points and for unknown shapes', () => {
    assert.equal(Bounds.fromShape(shape('polygon', {})), null);
    assert.equal(Bounds.fromShape(shape('path', { d: 'M0,0L10,10' })), null);
  });

  it('applies node frame defaults and ignores ellipses under node frame rules', () => {
    assert.deepEqual(Bounds.fromShape(shape('rect', {}), NODE_FRAME_SHAPE_RULES), {
      x: 0,
      y: 0,
      width: 100,
      height: 50
    });
    assert.equal(Bounds.fromShape(shape('ellipse', { rx: '5', ry: '5' }), NODE_FRAME_SHAPE_RULES), null);
  });
});

describe('Bounds.union and Bounds.enclosing', () => {
  it('unions two boxes', () => {
    assert.deepEqual(Bounds.union({ x: 0, y: 0, width: 10, height: 10 }, { x: 5, y: -5, width: 20, height: 5 }), {
      x: 0,
      y: -5,
      width: 25,
      height: 15
    });
  });

  it('encloses several boxes, negative coordinates included', () => {
    assert.deepEqual(
      Bounds.enclosing([
        { x: -10, y: 5, width: 20, height: 10 },
        { x: 0, y: -5, width: 5, height: 5 },
        { x: 30, y: 30, width: 1, height: 2 }
      ]),
      { x: -10, y: -5, width: 41, height: 37 }
    );
  });

  it('skips non-finite boxes and returns null when nothing is left', () => {
    assert.deepEqual(
      Bounds.enclosing([
        { x: NaN, y: 0, width: 1, height: 1 },
        { x: 2, y: 3, width: 4, height: 5 }
      ]),
      { x: 2, y: 3, width: 4, height: 5 }
    );
    assert.equal(Bounds.enclosing([]), null);
  });

  it('falls back when a diagram has no content shapes', () => {
    const fallback = { x: 0, y: 0, width: 1000, height: 1000 };
    assert.equal(Bounds.ofContent([], fallback), fallback);
  });
});

describe('Bounds.ofNodeFrame', () => {
  it('uses the default frame when the node has no shape', () => {
    assert.deepEqual(Bounds.ofNodeFrame(null, null), { x: -50, y: -25, width: 100, height: 50 });
  });

  it('sizes the frame around the foreignObject label when the shape gives no position', () => {
    const label = shape('foreignobject', { width: '60', height: '20' });
    assert.deepEqual(Bounds.ofNodeFrame(shape('path', {}), label), { x: -50, y: -25, width: 100, height: 50 });
    assert.deepEqual(Bounds.ofNodeFrame(null, shape('foreignobject', { width: '80', height: '30' })), {
      x: -60,
      y: -30,
      width: 120,
      height: 60
    });
  });
});

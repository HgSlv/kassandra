import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyMatrix,
  Bounds,
  composeMatrices,
  IDENTITY_MATRIX,
  Matrix,
  parseTransform,
  ShapeData
} from '../../src/domain';

const matrix = (a: number, b: number, c: number, d: number, e: number, f: number): Matrix => ({ a, b, c, d, e, f });

describe('parseTransform', () => {
  it('reads translate with one or two arguments, comma or space separated', () => {
    assert.deepEqual(parseTransform('translate(69.25, 35)'), matrix(1, 0, 0, 1, 69.25, 35));
    assert.deepEqual(parseTransform('translate(-60.75,61.25)'), matrix(1, 0, 0, 1, -60.75, 61.25));
    assert.deepEqual(parseTransform('translate(5 -3)'), matrix(1, 0, 0, 1, 5, -3));
    assert.deepEqual(parseTransform('translate(7)'), matrix(1, 0, 0, 1, 7, 0));
  });

  it('reads uniform and non-uniform scale', () => {
    assert.deepEqual(parseTransform('scale(.5)'), matrix(0.5, 0, 0, 0.5, 0, 0));
    assert.deepEqual(parseTransform('scale(2, 3)'), matrix(2, 0, 0, 3, 0, 0));
  });

  it('reads matrix(a b c d e f)', () => {
    assert.deepEqual(parseTransform('matrix(1 2 3 4 5 6)'), matrix(1, 2, 3, 4, 5, 6));
  });

  it('applies a list left to right, the last function first to points', () => {
    // translate(10, 0) scale(2): the point (1, 1) is scaled to (2, 2), then moved to (12, 2).
    const list = parseTransform('translate(10, 0) scale(2)');
    assert.deepEqual(applyMatrix(list, { x: 1, y: 1 }), { x: 12, y: 2 });
    const reversed = parseTransform('scale(2) translate(10, 0)');
    assert.deepEqual(applyMatrix(reversed, { x: 1, y: 1 }), { x: 22, y: 2 });
  });

  it('reads a missing attribute and unsupported functions as the identity', () => {
    assert.deepEqual(parseTransform(undefined), IDENTITY_MATRIX);
    assert.deepEqual(parseTransform(''), IDENTITY_MATRIX);
    assert.deepEqual(parseTransform('rotate(45)'), IDENTITY_MATRIX);
  });
});

describe('composeMatrices', () => {
  it('composes nested translates by adding them', () => {
    const outer = parseTransform('translate(100, 50)');
    const inner = parseTransform('translate(-20, 5)');
    assert.deepEqual(composeMatrices(outer, inner), matrix(1, 0, 0, 1, 80, 55));
  });

  it('scales an inner translate by an outer scale', () => {
    const composed = composeMatrices(parseTransform('scale(2)'), parseTransform('translate(3, 4)'));
    assert.deepEqual(composed, matrix(2, 0, 0, 2, 6, 8));
  });

  it('composes a matrix with nested translate and scale like the equivalent transform list', () => {
    const outer = parseTransform('matrix(0 1 -1 0 10 20)');
    const middle = parseTransform('translate(5, 0)');
    const inner = parseTransform('scale(3)');
    const nested = composeMatrices(composeMatrices(outer, middle), inner);
    assert.deepEqual(nested, parseTransform('matrix(0 1 -1 0 10 20) translate(5, 0) scale(3)'));
    // (1, 0) -> scale (3, 0) -> translate (8, 0) -> rotate 90 degrees and move: (10 - 0, 20 + 8).
    assert.deepEqual(applyMatrix(nested, { x: 1, y: 0 }), { x: 10, y: 28 });
  });

  it('leaves a matrix unchanged when composed with the identity', () => {
    const anyMatrix = matrix(1, 2, 3, 4, 5, 6);
    assert.deepEqual(composeMatrices(IDENTITY_MATRIX, anyMatrix), anyMatrix);
    assert.deepEqual(composeMatrices(anyMatrix, IDENTITY_MATRIX), anyMatrix);
  });
});

describe('Bounds of transformed shapes', () => {
  it('places the flowchart diamond of test-diagrams main where it is drawn', () => {
    // <g class="node" transform="translate(69.25, 277.25)">
    //   <polygon points="61.25,0 122.5,-61.25 61.25,-122.5 0,-61.25" transform="translate(-60.75, 61.25)"/>
    // Points span x 0..122.5 and y -122.5..0; the transforms add (69.25 - 60.75, 277.25 + 61.25) = (8.5, 338.5).
    const diamond: ShapeData = {
      tag: 'polygon',
      attributes: { points: '61.25,0 122.5,-61.25 61.25,-122.5 0,-61.25' },
      transform: composeMatrices(parseTransform('translate(69.25, 277.25)'), parseTransform('translate(-60.75, 61.25)'))
    };
    assert.deepEqual(Bounds.fromShape(diamond), { x: 8.5, y: 216, width: 122.5, height: 122.5 });
  });

  it('scales and mirrors a box with an axis-aligned matrix', () => {
    const box = { x: 1, y: 2, width: 10, height: 4 };
    assert.deepEqual(Bounds.transformed(box, parseTransform('translate(100, 0) scale(2, 3)')), {
      x: 102,
      y: 6,
      width: 20,
      height: 12
    });
    assert.deepEqual(Bounds.transformed(box, parseTransform('scale(-1, 1)')), { x: -11, y: 2, width: 10, height: 4 });
  });

  it('encloses the corners of a rotated box', () => {
    // A quarter turn maps (x, y) to (-y, x): the 10x4 box at (1, 2) becomes x -6..-2, y 1..11.
    const rotated = Bounds.transformed({ x: 1, y: 2, width: 10, height: 4 }, matrix(0, 1, -1, 0, 0, 0));
    assert.deepEqual(rotated, { x: -6, y: 1, width: 4, height: 10 });
  });

  it('unions content shapes in absolute coordinates', () => {
    const rect = (x: string, transform: string): ShapeData => ({
      tag: 'rect',
      attributes: { x, y: '0', width: '10', height: '10' },
      transform: parseTransform(transform)
    });
    const fallback = { x: 0, y: 0, width: 1, height: 1 };
    assert.deepEqual(Bounds.ofContent([rect('-5', 'translate(100, 40)'), rect('0', 'scale(2)')], fallback), {
      x: 0,
      y: 0,
      width: 105,
      height: 50
    });
  });
});

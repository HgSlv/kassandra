export interface Point {
  readonly x: number;
  readonly y: number;
}

/**
 * 2D affine transform as in SVG `matrix(a b c d e f)`: a point (x, y) maps to
 * (a*x + c*y + e, b*x + d*y + f).
 */
export interface Matrix {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly e: number;
  readonly f: number;
}

export const IDENTITY_MATRIX: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

/** The transform that applies `inner` first, then `outer` (`outer × inner`). */
export function composeMatrices(outer: Matrix, inner: Matrix): Matrix {
  return {
    a: outer.a * inner.a + outer.c * inner.b,
    b: outer.b * inner.a + outer.d * inner.b,
    c: outer.a * inner.c + outer.c * inner.d,
    d: outer.b * inner.c + outer.d * inner.d,
    e: outer.a * inner.e + outer.c * inner.f + outer.e,
    f: outer.b * inner.e + outer.d * inner.f + outer.f
  };
}

export function applyMatrix(matrix: Matrix, { x, y }: Point): Point {
  return { x: matrix.a * x + matrix.c * y + matrix.e, y: matrix.b * x + matrix.d * y + matrix.f };
}

export const isIdentityMatrix = (matrix: Matrix): boolean =>
  matrix.a === 1 && matrix.b === 0 && matrix.c === 0 && matrix.d === 1 && matrix.e === 0 && matrix.f === 0;

/** The matrix without its translation: how lengths and directions map. */
export const linearPart = (matrix: Matrix): Matrix => ({ ...matrix, e: 0, f: 0 });

function transformFunction(name: string, args: readonly number[]): Matrix {
  if (name === 'translate') {
    return { ...IDENTITY_MATRIX, e: args[0] ?? 0, f: args[1] ?? 0 };
  }
  if (name === 'scale') {
    const scaleX = args[0] ?? 1;
    return { ...IDENTITY_MATRIX, a: scaleX, d: args[1] ?? scaleX };
  }
  if (name === 'matrix' && args.length === 6) {
    const [a, b, c, d, e, f] = args;
    return { a, b, c, d, e, f };
  }
  return IDENTITY_MATRIX;
}

/**
 * Parses an SVG `transform` attribute. Supports translate, scale and matrix, the functions
 * Mermaid emits; any other function is read as the identity.
 */
export function parseTransform(transform: string | undefined): Matrix {
  let matrix = IDENTITY_MATRIX;
  if (!transform) return matrix;
  for (const match of transform.matchAll(/([a-zA-Z]+)\s*\(([^)]*)\)/g)) {
    const args = match[2]
      .split(/[\s,]+/)
      .filter((token) => token.length > 0)
      .map(Number);
    matrix = composeMatrices(matrix, transformFunction(match[1], args));
  }
  return matrix;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** An SVG `matrix(a b c d e f)`: (x, y) maps to (a*x + c*y + e, b*x + d*y + f). */
export interface Matrix {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly e: number;
  readonly f: number;
}

export const IDENTITY_MATRIX: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

/** Applies `inner` first, then `outer`. */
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

export const withoutTranslation = (matrix: Matrix): Matrix => ({ ...matrix, e: 0, f: 0 });

function transformFunction(name: string, args: readonly number[]): Matrix {
  if (name === 'translate') {
    const [translateX = 0, translateY = 0] = args;
    return { ...IDENTITY_MATRIX, e: translateX, f: translateY };
  }
  if (name === 'scale') {
    const [scaleX = 1, scaleY = scaleX] = args;
    return { ...IDENTITY_MATRIX, a: scaleX, d: scaleY };
  }
  if (name === 'matrix' && args.length === 6) {
    const [a, b, c, d, e, f] = args;
    return { a, b, c, d, e, f };
  }
  return IDENTITY_MATRIX;
}

/** Mermaid emits only translate, scale and matrix; any other function is read as the identity. */
export function parseTransform(transform: string | undefined): Matrix {
  let matrix = IDENTITY_MATRIX;
  if (!transform) return matrix;
  for (const [, name, argumentList] of transform.matchAll(/([a-zA-Z]+)\s*\(([^)]*)\)/g)) {
    const args = argumentList
      .split(/[\s,]+/)
      .filter((token) => token.length > 0)
      .map(Number);
    matrix = composeMatrices(matrix, transformFunction(name, args));
  }
  return matrix;
}

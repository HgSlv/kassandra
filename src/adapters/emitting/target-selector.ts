/**
 * `#master-svg:has(#one-diagram:target)` makes a browser search the whole file, once for each diagram. So diagrams are
 * numbered, and each has a class for every binary digit of its number that is 1. That leaves one search per digit,
 * which browsers remember: 10 for 1,000 diagrams.
 */
const digitClass = (digit: number): string => `bit-${digit}`;

const isDigitSet = (targetNumber: number, digit: number): boolean => Math.floor(targetNumber / 2 ** digit) % 2 === 1;

const digitsFor = (targetCount: number): number[] =>
  Array.from({ length: Math.ceil(Math.log2(Math.max(1, targetCount))) }, (_, digit) => digit);

export const targetClasses = (targetNumber: number, targetCount: number): string[] =>
  digitsFor(targetCount)
    .filter((digit) => isDigitSet(targetNumber, digit))
    .map(digitClass);

/** Selects the presentation while the diagram with this number is the URL target. */
export const whileTargeted = (targetNumber: number, targetCount: number): string =>
  [
    '#master-svg:has(.child-diagram:target)',
    ...digitsFor(targetCount).map((digit) =>
      isDigitSet(targetNumber, digit)
        ? `:has(.${digitClass(digit)}:target)`
        : `:not(:has(.${digitClass(digit)}:target))`
    )
  ].join('');

/**
 * With `:has(#id:target)` a browser searches the whole file once per diagram, so each diagram gets the classes for the
 * bits of its number instead: 1,000 diagrams then take 10 searches.
 */
const bitClass = (bit: number): string => `bit-${bit}`;

const isBitSet = (targetNumber: number, bit: number): boolean => Math.floor(targetNumber / 2 ** bit) % 2 === 1;

const bitsNeededFor = (targetCount: number): number[] =>
  Array.from({ length: Math.ceil(Math.log2(Math.max(1, targetCount))) }, (_, bit) => bit);

export const targetClasses = (targetNumber: number, targetCount: number): string[] =>
  bitsNeededFor(targetCount)
    .filter((bit) => isBitSet(targetNumber, bit))
    .map(bitClass);

export const presentationWhileTargeted = (targetNumber: number, targetCount: number): string =>
  [
    '#master-svg:has(.child-diagram:target)',
    ...bitsNeededFor(targetCount).map((bit) =>
      isBitSet(targetNumber, bit) ? `:has(.${bitClass(bit)}:target)` : `:not(:has(.${bitClass(bit)}:target))`
    )
  ].join('');

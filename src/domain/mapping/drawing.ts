/** People can only hold a few models in mind at a time. */
export const MAX_BOXES_PER_DRAWING = 7;

export interface Box {
  readonly label: string;
  readonly isFolder: boolean;
  readonly opens?: Drawing;
}

export interface Arrow<End = Box> {
  readonly from: End;
  readonly to: End;
  readonly dependencyCount: number;
}

export interface Drawing {
  readonly title: string;
  readonly boxes: readonly Box[];
  readonly arrows: readonly Arrow[];
}

export function redirectArrows<End>(arrows: readonly Arrow<End>[], boxFor: (end: End) => Box | undefined): Arrow[] {
  const countsBySource = new Map<Box, Map<Box, number>>();
  for (const { from, to, dependencyCount } of arrows) {
    const [source, target] = [boxFor(from), boxFor(to)];
    const isInsideOneBox = source === target;
    if (!source || !target || isInsideOneBox) continue;
    const countByTarget = countsBySource.get(source) ?? new Map<Box, number>();
    countsBySource.set(source, countByTarget.set(target, (countByTarget.get(target) ?? 0) + dependencyCount));
  }
  return [...countsBySource].flatMap(([from, countByTarget]) =>
    [...countByTarget].map(([to, dependencyCount]) => ({ from, to, dependencyCount }))
  );
}

export function arrowsWithin(boxes: readonly Box[], arrows: readonly Arrow[]): Arrow[] {
  const inside = new Set(boxes);
  return arrows.filter(({ from, to }) => inside.has(from) && inside.has(to));
}

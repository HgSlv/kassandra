/** People can only hold a few models in mind at a time. */
export const MAX_BOXES_PER_DRAWING = 7;

export interface Box {
  readonly label: string;
  readonly isFolder: boolean;
  /** What clicking the box shows. */
  readonly opens?: Drawing;
}

export interface Arrow {
  readonly from: Box;
  readonly to: Box;
  /** How many dependencies the arrow stands for. */
  readonly weight: number;
}

export interface Drawing {
  readonly title: string;
  readonly boxes: readonly Box[];
  readonly arrows: readonly Arrow[];
}

/** Redraws arrows between the boxes that now stand for their ends; arrows inside one box disappear. */
export function redirectArrows(arrows: readonly Arrow[], standInFor: (box: Box) => Box | undefined): Arrow[] {
  const redirected = new Map<Box, Map<Box, number>>();
  for (const { from, to, weight } of arrows) {
    const [source, target] = [standInFor(from), standInFor(to)];
    if (!source || !target || source === target) continue;
    const weightByTarget = redirected.get(source) ?? new Map<Box, number>();
    redirected.set(source, weightByTarget.set(target, (weightByTarget.get(target) ?? 0) + weight));
  }
  return [...redirected].flatMap(([from, weightByTarget]) =>
    [...weightByTarget].map(([to, weight]) => ({ from, to, weight }))
  );
}

export function arrowsWithin(boxes: readonly Box[], arrows: readonly Arrow[]): Arrow[] {
  const inside = new Set(boxes);
  return arrows.filter(({ from, to }) => inside.has(from) && inside.has(to));
}

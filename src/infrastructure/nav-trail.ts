import { PresentationPlan } from '../domain';

/** A diagram on the way from the root's child down to a zoom target. */
export interface TrailEntry {
  readonly name: string;
  readonly targetId: string;
}

/** A crumb as drawn: `targetId` and `backTo` are set together for every crumb that links up. */
export interface Crumb {
  readonly label: string;
  readonly targetId?: string;
  readonly backTo?: string;
}

export const ELLIPSIS = '…';
export const CRUMB_SEPARATOR = ' / ';

/**
 * The diagrams from the root's child down to `targetId`, ending with the target itself. A diagram
 * linked from several places follows its first link, as the camera does. The root's own target
 * (reached by a link back to the root) is the target alone.
 */
export function buildTrail(
  plan: Pick<PresentationPlan, 'rootName' | 'links' | 'cameraRules'>,
  targetId: string
): TrailEntry[] {
  const targetIdOf = new Map(plan.cameraRules.map((rule) => [rule.diagramName, rule.targetId]));
  const nameOf = new Map(plan.cameraRules.map((rule) => [rule.targetId, rule.diagramName]));
  const parentOf = new Map<string, string>();
  for (const { parentName, childName } of plan.links) {
    if (!parentOf.has(childName)) parentOf.set(childName, parentName);
  }

  const trail: TrailEntry[] = [];
  const seen = new Set<string>();
  let name = nameOf.get(targetId);
  while (name !== undefined && name !== plan.rootName && !seen.has(name)) {
    seen.add(name);
    trail.unshift({ name, targetId: targetIdOf.get(name) ?? targetId });
    name = parentOf.get(name);
  }
  // A child that links back to the root has a camera rule of its own; its trail is itself.
  const targetName = nameOf.get(targetId);
  if (trail.length === 0 && targetName !== undefined) return [{ name: targetName, targetId }];
  return trail;
}

/**
 * Fits a trail into `maxWidth` (as measured by `measure`, which is told whether a label is the current, last crumb; the separator is measured without) without clipping a glyph. First, when it
 * has more than two crumbs, the leading ones collapse into one "…" crumb that links to the deepest
 * of them; the last two stay whole. Then, if it is still too wide, the longest crumb loses its
 * last character (and gets "…") until it fits or every crumb is down to one character.
 */
export function fitTrail(
  trail: readonly TrailEntry[],
  maxWidth: number,
  measure: (text: string, isCurrent?: boolean) => number
): Crumb[] {
  const widthOf = (labels: readonly string[]): number =>
    labels.reduce((sum, label, index) => sum + measure(label, index === labels.length - 1), 0) +
    measure(CRUMB_SEPARATOR) * (labels.length - 1);
  const asCrumb = (entry: TrailEntry, isCurrent: boolean): Crumb =>
    isCurrent ? { label: entry.name } : { label: entry.name, targetId: entry.targetId, backTo: entry.name };

  const lastIndex = trail.length - 1;
  let crumbs = trail.map((entry, index) => asCrumb(entry, index === lastIndex));
  if (widthOf(crumbs.map((crumb) => crumb.label)) > maxWidth && trail.length > 2) {
    const deepestHidden = trail[trail.length - 3];
    crumbs = [
      { label: ELLIPSIS, targetId: deepestHidden.targetId, backTo: deepestHidden.name },
      ...crumbs.slice(trail.length - 2)
    ];
  }

  const glyphs = crumbs.map((crumb) => Array.from(crumb.label));
  const kept = glyphs.map((chars) => chars.length);
  const labelAt = (index: number): string =>
    kept[index] === glyphs[index].length
      ? crumbs[index].label
      : `${glyphs[index].slice(0, kept[index]).join('').trimEnd()}${ELLIPSIS}`;
  const labels = (): string[] => crumbs.map((_, index) => labelAt(index));
  const isTruncatable = (index: number): boolean => crumbs[index].label !== ELLIPSIS && kept[index] > 1;

  while (widthOf(labels()) > maxWidth) {
    const candidates = crumbs.map((_, index) => index).filter(isTruncatable);
    if (candidates.length === 0) break;
    const longest = candidates.reduce((best, index) =>
      measure(labelAt(index), index === crumbs.length - 1) > measure(labelAt(best), best === crumbs.length - 1)
        ? index
        : best
    );
    kept[longest] -= 1;
  }
  return crumbs.map((crumb, index) => ({ ...crumb, label: labelAt(index) }));
}

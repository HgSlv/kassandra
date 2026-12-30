import { PresentationPlan } from '../../domain';

export interface TrailEntry {
  readonly name: string;
  readonly targetId: string;
}

export interface CrumbLink {
  readonly targetId: string;
  readonly diagramName: string;
}

export interface Crumb {
  readonly label: string;
  /** Absent for the current, last crumb. */
  readonly link?: CrumbLink;
}

export const ELLIPSIS = '…';
export const CRUMB_SEPARATOR = ' / ';
const CRUMBS_NEVER_COLLAPSED = 2;

/** From the root's child down to the target; a diagram linked from several places follows the copy the camera zooms to. */
export function buildTrail({ cameraRules }: Pick<PresentationPlan, 'cameraRules'>, targetId: string): TrailEntry[] {
  const ruleByName = new Map(cameraRules.map((rule) => [rule.diagramName, rule]));
  const trail: TrailEntry[] = [];
  // The root has no camera rule, so the walk up ends there.
  let rule = cameraRules.find((candidate) => candidate.targetId === targetId);
  while (rule) {
    trail.unshift({ name: rule.diagramName, targetId: rule.targetId });
    rule = ruleByName.get(rule.parentName);
  }
  return trail;
}

/** The width of a label, which depends on whether it is the current, last crumb's. */
export type CrumbWidth = (label: string, isCurrent: boolean) => number;

const linkTo = ({ name, targetId }: TrailEntry): CrumbLink => ({ targetId, diagramName: name });

function collapseLeadingCrumbs(trail: readonly TrailEntry[], crumbs: readonly Crumb[]): Crumb[] {
  const deepestCollapsed = trail[trail.length - CRUMBS_NEVER_COLLAPSED - 1];
  return [{ label: ELLIPSIS, link: linkTo(deepestCollapsed) }, ...crumbs.slice(-CRUMBS_NEVER_COLLAPSED)];
}

/** Whole characters are dropped, never half of a surrogate pair. */
function truncateLongestUntil(
  fits: (labels: readonly string[]) => boolean,
  labels: readonly string[],
  crumbWidth: CrumbWidth
): string[] {
  const characters = labels.map((label) => Array.from(label));
  const keptCounts = characters.map(({ length }) => length);
  const labelAt = (index: number): string =>
    keptCounts[index] === characters[index].length
      ? labels[index]
      : `${characters[index].slice(0, keptCounts[index]).join('').trimEnd()}${ELLIPSIS}`;
  const widthAt = (index: number): number => crumbWidth(labelAt(index), index === labels.length - 1);
  const indexes = labels.map((_label, index) => index);

  while (!fits(indexes.map(labelAt))) {
    const truncatable = indexes.filter((index) => labels[index] !== ELLIPSIS && keptCounts[index] > 1);
    if (truncatable.length === 0) break;
    const widest = truncatable.reduce((best, index) => (widthAt(index) > widthAt(best) ? index : best));
    keptCounts[widest] -= 1;
  }
  return indexes.map(labelAt);
}

/** Collapses the leading crumbs into a "…" first, and shortens labels only if that is not enough. */
export function fitTrail(
  trail: readonly TrailEntry[],
  maxWidth: number,
  crumbWidth: CrumbWidth,
  separatorWidth: number
): Crumb[] {
  const fits = (labels: readonly string[]): boolean => {
    const crumbsWidth = labels.reduce(
      (total, label, index) => total + crumbWidth(label, index === labels.length - 1),
      0
    );
    return crumbsWidth + separatorWidth * (labels.length - 1) <= maxWidth;
  };

  const wholeCrumbs = trail.map((entry, index): Crumb => {
    const isCurrent = index === trail.length - 1;
    return isCurrent ? { label: entry.name } : { label: entry.name, link: linkTo(entry) };
  });
  const isCollapsible = trail.length > CRUMBS_NEVER_COLLAPSED;
  const crumbs =
    isCollapsible && !fits(trail.map(({ name }) => name)) ? collapseLeadingCrumbs(trail, wholeCrumbs) : wholeCrumbs;

  const labels = truncateLongestUntil(
    fits,
    crumbs.map(({ label }) => label),
    crumbWidth
  );
  return crumbs.map((crumb, index) => ({ ...crumb, label: labels[index] }));
}

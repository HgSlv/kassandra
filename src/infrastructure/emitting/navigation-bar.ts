import { NAV_BAND_HEIGHT, PresentationPlan } from '../../domain';
import { escapeXml } from './escape-xml';
import { buildTrail, CRUMB_SEPARATOR, Crumb, CrumbWidth, ELLIPSIS, fitTrail } from './breadcrumb-trail';

export const NAV_FONT_SIZE = 15;

const NAV_HEIGHT = 40;
const NAV_MARGIN = (NAV_BAND_HEIGHT - NAV_HEIGHT) / 2;
export const NAV_BAR = {
  x: NAV_MARGIN,
  y: NAV_MARGIN,
  height: NAV_HEIGHT,
  buttonInset: 4,
  crumbsX: 67,
  endPadding: 18
} as const;
const DIVIDER_X = NAV_BAR.crumbsX - 10;
const DIVIDER_INSET = 11;
const BUTTON_SIZE = NAV_BAR.height - 2 * NAV_BAR.buttonInset;

/** The transparent rect makes the whole left end of the pill the tap target. */
const BUTTON_ORIGIN = { x: NAV_BAR.x + NAV_BAR.buttonInset, y: NAV_BAR.y + NAV_BAR.buttonInset };
const BACK_BUTTON = `
    <a href="#">
      <title>Back to overview</title>
      <rect x="${NAV_BAR.x}" y="${NAV_BAR.y}" width="${DIVIDER_X - NAV_BAR.x}" height="${NAV_BAR.height}" rx="${NAV_BAR.height / 2}" fill="transparent" />
      <rect class="nav-reset-hit" x="${BUTTON_ORIGIN.x}" y="${BUTTON_ORIGIN.y}" width="${BUTTON_SIZE}" height="${BUTTON_SIZE}" rx="${BUTTON_SIZE / 2}" />
      <path class="nav-reset-icon" transform="translate(${BUTTON_ORIGIN.x}, ${BUTTON_ORIGIN.y})" d="M18.5 10.5 L13 16 L18.5 21.5" />
    </a>
  `;

function estimatedCharacterWidthInEm(character: string): number {
  if (character === ELLIPSIS) return 0.8;
  if (/[ilj.,:;'|!\s]/.test(character)) return 0.3;
  if (/[frt\-()]/.test(character)) return 0.4;
  if (/[mwMW]/.test(character)) return 0.88;
  if (/[A-Z]/.test(character)) return 0.7;
  return 0.6;
}

/** SVG cannot size the pill to its text; the pill's end padding absorbs the difference between system fonts. */
const estimatedTextWidth = (text: string): number =>
  NAV_FONT_SIZE *
  Array.from(text).reduce((totalInEm, character) => totalInEm + estimatedCharacterWidthInEm(character), 0);

/** Link crumbs, at weight 500, draw about 5% narrower than the estimate; the current one, at 700, does not. */
const LINK_WIDTH_FACTOR = 0.95;

const crumbWidth: CrumbWidth = (label, isCurrent) => estimatedTextWidth(label) * (isCurrent ? 1 : LINK_WIDTH_FACTOR);

export const NARROW_WINDOW_MAX = 599;
/** In design units, so that the scaled portrait pill (see `portraitNavCss`) stays inside the window. */
const WIDE_PILL_MAX = 480;
const NARROW_PILL_MAX = 260;

export const pillClass = (cameraRuleIndex: number): string => `nav-title-${cameraRuleIndex}`;

const pillTextMax = (pillMax: number): number => pillMax - (NAV_BAR.crumbsX - NAV_BAR.x) - NAV_BAR.endPadding;

/** 40 design units draw at 44px or more. */
const MIN_TAP_TARGET_WIDTH = NAV_BAR.height;
const SEPARATOR_WIDTH = estimatedTextWidth(CRUMB_SEPARATOR);
const TEXT_BASELINE_OFFSET = 5;
const TEXT_BASELINE_Y = NAV_BAR.y + NAV_BAR.height / 2 + TEXT_BASELINE_OFFSET;

interface PlacedCrumb {
  readonly crumb: Crumb;
  readonly start: number;
  readonly end: number;
  readonly separatorX: number;
}

/** Crumbs are drawn exactly as wide as computed (`textLength`), so separators and tap targets can be placed exactly. */
function placeCrumbs(crumbs: readonly Crumb[]): PlacedCrumb[] {
  let start = NAV_BAR.crumbsX;
  return crumbs.map((crumb, index) => {
    const end = start + crumbWidth(crumb.label, index === crumbs.length - 1);
    const placedCrumb = { crumb, start, end, separatorX: end + SEPARATOR_WIDTH / 2 };
    start = end + SEPARATOR_WIDTH;
    return placedCrumb;
  });
}

interface TapTarget {
  readonly left: number;
  readonly right: number;
}

/** Adjacent targets meet at the separator, or further right when a short crumb needs the room, but never overlap. */
function linkTapTargets(placedCrumbs: readonly PlacedCrumb[]): TapTarget[] {
  const linkCrumbs = placedCrumbs.slice(0, -1);
  let left = DIVIDER_X;
  return linkCrumbs.map(({ separatorX }, index) => {
    const nextCrumb = placedCrumbs[index + 1];
    const right = Math.min(nextCrumb.start, Math.max(separatorX, left + MIN_TAP_TARGET_WIDTH));
    const tapTarget = { left, right };
    left = right;
    return tapTarget;
  });
}

const textElement = (start: number, end: number, content: string): string =>
  `<text x="${start}" y="${TEXT_BASELINE_Y}" textLength="${end - start}" lengthAdjust="spacing">${content}</text>`;

const crumbElement = ({ crumb, start, end }: PlacedCrumb, tapTarget: TapTarget | undefined): string => {
  const label = escapeXml(crumb.label);
  if (!crumb.link || !tapTarget) {
    return textElement(start, end, `<tspan class="crumb-current">${label}</tspan>`);
  }
  const { left, right } = tapTarget;
  const { targetId, diagramName } = crumb.link;
  const tapArea = `<rect class="crumb-hit" x="${left}" y="${NAV_BAR.y}" width="${right - left}" height="${NAV_BAR.height}" fill="transparent" />`;
  return `<a href="#${targetId}"><title>Back to ${escapeXml(diagramName)}</title>${tapArea}${textElement(start, end, `<tspan>${label}</tspan>`)}</a>`;
};

function pillElement(classes: string, crumbs: readonly Crumb[], tooltip: string): string {
  const { x, y, height, endPadding } = NAV_BAR;
  const placedCrumbs = placeCrumbs(crumbs);
  const tapTargets = linkTapTargets(placedCrumbs);
  const currentCrumb = placedCrumbs[placedCrumbs.length - 1];
  const width = currentCrumb.end - x + endPadding;
  const separators = placedCrumbs
    .slice(0, -1)
    .map(
      ({ separatorX }) =>
        `<text class="crumb-separator" x="${separatorX}" y="${TEXT_BASELINE_Y}" text-anchor="middle">/</text>`
    )
    .join('');
  const crumbElements = placedCrumbs.map((crumb, index) => crumbElement(crumb, tapTargets[index])).join('');
  return (
    `<g class="${classes}">` +
    `<title>${escapeXml(tooltip)}</title>` +
    `<rect x="${x}" y="${y}" width="${Math.round(width)}" height="${height}" rx="${height / 2}" />` +
    `<line x1="${DIVIDER_X}" y1="${y + DIVIDER_INSET}" x2="${DIVIDER_X}" y2="${y + height - DIVIDER_INSET}" />` +
    separators +
    crumbElements +
    `</g>`
  );
}

/** A trail that differs between the wide and the narrow pill is drawn twice, and CSS shows one. */
const breadcrumbPills = (plan: PresentationPlan): string =>
  plan.cameraRules
    .map((rule, index) => {
      const trail = buildTrail(plan, rule.targetId);
      const fullTrail = trail.map((entry) => entry.name).join(CRUMB_SEPARATOR);
      const wide = fitTrail(trail, pillTextMax(WIDE_PILL_MAX), crumbWidth, SEPARATOR_WIDTH);
      const narrow = fitTrail(trail, pillTextMax(NARROW_PILL_MAX), crumbWidth, SEPARATOR_WIDTH);
      const classes = `nav-title ${pillClass(index)}`;
      if (JSON.stringify(wide) === JSON.stringify(narrow)) return pillElement(classes, wide, fullTrail);
      return (
        pillElement(`${classes} nav-wide`, wide, fullTrail) + pillElement(`${classes} nav-narrow`, narrow, fullTrail)
      );
    })
    .join('');

export const navigationBarMarkup = (plan: PresentationPlan): string => breadcrumbPills(plan) + BACK_BUTTON;

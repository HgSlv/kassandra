import { NAV_BAND_HEIGHT, PresentationPlan } from '../../domain';
import { escapeXml } from './escape-xml';
import { buildTrail, CRUMB_SEPARATOR, Crumb, ELLIPSIS, fitTrail } from './breadcrumb-trail';

export const NAV_FONT_SIZE = 15;

/**
 * The navigation bar: a pill in the top-left corner of the design space, centred in the nav band
 * the cameras keep clear, holding a back button and the title. The design space stays at the top of
 * the window except on tall windows.
 */
export const NAV_HEIGHT = 40;
const NAV_MARGIN = (NAV_BAND_HEIGHT - NAV_HEIGHT) / 2;
export const NAV_BAR = {
  x: NAV_MARGIN,
  y: NAV_MARGIN,
  height: NAV_HEIGHT,
  buttonInset: 4,
  titleX: 67,
  endPadding: 18
} as const;
const DIVIDER_X = NAV_BAR.titleX - 10;
const DIVIDER_INSET = 11;

/**
 * A round back button at the left end of the navigation bar, shown only while a child diagram is
 * the target. The invisible rect before it makes the whole left end of the pill, as high as the
 * pill, the tap target.
 */
const BUTTON_ORIGIN = { x: NAV_BAR.x + NAV_BAR.buttonInset, y: NAV_BAR.y + NAV_BAR.buttonInset };
const RESET_BUTTON = `
    <a href="#">
      <title>Back to overview</title>
      <rect x="${NAV_BAR.x}" y="${NAV_BAR.y}" width="${DIVIDER_X - NAV_BAR.x}" height="${NAV_BAR.height}" rx="${NAV_BAR.height / 2}" fill="transparent" />
      <rect class="nav-reset-hit" x="${BUTTON_ORIGIN.x}" y="${BUTTON_ORIGIN.y}" width="32" height="32" rx="16" />
      <path class="nav-reset-icon" transform="translate(${BUTTON_ORIGIN.x}, ${BUTTON_ORIGIN.y})" d="M18.5 10.5 L13 16 L18.5 21.5" />
    </a>
  `;

/**
 * An estimate of a text's width in the system UI font: SVG cannot size the pill to its text, and
 * the end padding absorbs the difference between fonts.
 */
const estimatedTextWidth = (text: string): number =>
  NAV_FONT_SIZE *
  Array.from(text).reduce((em, char) => {
    if (char === ELLIPSIS) return em + 0.8;
    if (/[ilj.,:;'|!\s]/.test(char)) return em + 0.3;
    if (/[frt\-()]/.test(char)) return em + 0.4;
    if (/[mwMW]/.test(char)) return em + 0.88;
    if (/[A-Z]/.test(char)) return em + 0.7;
    return em + 0.6;
  }, 0);

/**
 * Rendered width over the estimate: link crumbs (weight 500) run about 5% under it. The current crumb
 * (weight 700) keeps the plain estimate, so no label truncates earlier than the estimate alone allows.
 */
const LINK_WIDTH_FACTOR = 0.95;
const CURRENT_WIDTH_FACTOR = 1;

/** The width a crumb's text is drawn at (see `textLength`): the estimate for its weight. */
const crumbWidth = (label: string, isCurrent: boolean): number =>
  estimatedTextWidth(label) * (isCurrent ? CURRENT_WIDTH_FACTOR : LINK_WIDTH_FACTOR);

/** Windows this wide or narrower get the narrow pill. */
export const NARROW_WINDOW_MAX = 599;
/**
 * The widest the pill may be, in design units, for `(x + width) * portraitScale` to stay inside the
 * window: 275 at 320px, where the scale is 4.15, and 507 from 600px up, where it is at most 2.3.
 */
const WIDE_PILL_MAX = 480;
const NARROW_PILL_MAX = 260;

/** The class of the pill shown for the camera rule at `index`. */
export const pillClass = (index: number): string => `nav-title-${index}`;

const pillTextMax = (pillMax: number): number => pillMax - (NAV_BAR.titleX - NAV_BAR.x) - NAV_BAR.endPadding;

/** Narrowest tap target, in design units, a link crumb is given; 40 units draw at 44px or more. */
const MIN_CRUMB_HIT_WIDTH = NAV_BAR.height;
const SEPARATOR_WIDTH = estimatedTextWidth(CRUMB_SEPARATOR);
const TEXT_BASELINE_Y = NAV_BAR.y + NAV_BAR.height / 2 + 5;

interface PlacedCrumb {
  readonly crumb: Crumb;
  readonly start: number;
  readonly end: number;
  readonly separatorX: number;
}

/**
 * Each crumb is its own text, started where the widths of the crumbs and separators before it end
 * and drawn exactly as wide as computed (`textLength`), so the separators sit midway between the
 * crumbs and the tap target behind a link can be placed exactly.
 */
function placeCrumbs(crumbs: readonly Crumb[]): PlacedCrumb[] {
  let start = NAV_BAR.titleX;
  return crumbs.map((crumb, index) => {
    const end = start + crumbWidth(crumb.label, index === crumbs.length - 1);
    const placed = { crumb, start, end, separatorX: end + SEPARATOR_WIDTH / 2 };
    start = end + SEPARATOR_WIDTH;
    return placed;
  });
}

interface HitBounds {
  readonly left: number;
  readonly right: number;
}

/**
 * The tap targets of the link crumbs, which are all but the last: full pill height, from the
 * divider (or the previous target) to the next crumb, never overlapping. A target's end is the
 * middle of the separator after it, pushed out as far as the next crumb's text when that is needed
 * to reach MIN_CRUMB_HIT_WIDTH.
 */
function hitBounds(placedCrumbs: readonly PlacedCrumb[]): HitBounds[] {
  let left = DIVIDER_X;
  return placedCrumbs.slice(0, -1).map(({ separatorX }, index) => {
    const right = Math.min(placedCrumbs[index + 1].start, Math.max(separatorX, left + MIN_CRUMB_HIT_WIDTH));
    const bounds = { left, right };
    left = right;
    return bounds;
  });
}

const textElement = (start: number, end: number, content: string): string =>
  `<text x="${start}" y="${TEXT_BASELINE_Y}" textLength="${end - start}" lengthAdjust="spacing">${content}</text>`;

/** A link crumb, with a tap target behind its text when `bounds` is given; the current one is plain text. */
const crumbElement = ({ crumb, start, end }: PlacedCrumb, bounds: HitBounds | undefined): string => {
  const label = escapeXml(crumb.label);
  const { targetId, backTo } = crumb;
  if (targetId === undefined || backTo === undefined || bounds === undefined) {
    return textElement(start, end, `<tspan class="crumb-current">${label}</tspan>`);
  }
  const { left, right } = bounds;
  const hit = `<rect class="crumb-hit" x="${left}" y="${NAV_BAR.y}" width="${right - left}" height="${NAV_BAR.height}" fill="transparent" />`;
  return `<a href="#${targetId}"><title>Back to ${escapeXml(backTo)}</title>${hit}${textElement(start, end, `<tspan>${label}</tspan>`)}</a>`;
};

/** One pill: the crumbs after the divider, the full trail as its tooltip. */
function pillElement(classes: string, crumbs: readonly Crumb[], fullTrail: string): string {
  const { x, y, height, endPadding } = NAV_BAR;
  const placedCrumbs = placeCrumbs(crumbs);
  const bounds = hitBounds(placedCrumbs);
  const width = placedCrumbs[placedCrumbs.length - 1].end - x + endPadding;
  const separators = placedCrumbs
    .slice(0, -1)
    .map(
      ({ separatorX }) =>
        `<text class="crumb-separator" x="${separatorX}" y="${TEXT_BASELINE_Y}" text-anchor="middle">/</text>`
    )
    .join('');
  const trail = placedCrumbs.map((crumb, index) => crumbElement(crumb, bounds[index])).join('');
  return (
    `<g class="${classes}">` +
    `<title>${escapeXml(fullTrail)}</title>` +
    `<rect x="${x}" y="${y}" width="${Math.round(width)}" height="${height}" rx="${height / 2}" />` +
    `<line x1="${DIVIDER_X}" y1="${y + DIVIDER_INSET}" x2="${DIVIDER_X}" y2="${y + height - DIVIDER_INSET}" />` +
    separators +
    trail +
    `</g>`
  );
}

/**
 * The navigation bar of every zoom target: a pill behind the back button holding the breadcrumb
 * trail down to the target, shown while that target is selected. Every ancestor crumb links up.
 * A trail that differs between the wide and the narrow pill is drawn twice, one per window class.
 */
const breadcrumbPills = (plan: PresentationPlan): string =>
  plan.cameraRules
    .map((rule, index) => {
      const trail = buildTrail(plan, rule.targetId);
      const fullTrail = trail.map((entry) => entry.name).join(CRUMB_SEPARATOR);
      const wide = fitTrail(trail, pillTextMax(WIDE_PILL_MAX), crumbWidth, SEPARATOR_WIDTH);
      const narrow = fitTrail(trail, pillTextMax(NARROW_PILL_MAX), crumbWidth, SEPARATOR_WIDTH);
      const base = `nav-title ${pillClass(index)}`;
      if (JSON.stringify(wide) === JSON.stringify(narrow)) return pillElement(base, wide, fullTrail);
      return pillElement(`${base} nav-wide`, wide, fullTrail) + pillElement(`${base} nav-narrow`, narrow, fullTrail);
    })
    .join('');

/** The pill of every zoom target and the back button, as SVG markup for the end of the master `<svg>`. */
export const navigationBarMarkup = (plan: PresentationPlan): string => breadcrumbPills(plan) + RESET_BUTTON;

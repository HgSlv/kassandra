import * as cheerio from 'cheerio';
import { PresentationEmitter } from '../application';
import {
  cameraTranslation,
  CameraRule,
  CHROME_BAND_HEIGHT,
  ChildWrapperStep,
  ChildWrapperTransform,
  DESIGN_FIT_AREA,
  DESIGN_VIEWPORT,
  Frame,
  PlanStep,
  PresentationPlan
} from '../domain';
import {
  ACCENT,
  ACCENT_TINT,
  FONT,
  GROUND,
  NAV_BORDER,
  NAV_ICON,
  NAV_SEPARATOR,
  NAV_TEXT,
  NAV_TEXT_MUTED
} from './diagram-palette';
import { buildTrail, CRUMB_SEPARATOR, Crumb, ELLIPSIS, fitTrail } from './nav-trail';
import { CheerioParsedDiagrams, DiagramDocument } from './cheerio-svg-parser';

const formatCameraTransform = (frame: Frame): string => {
  const translation = cameraTranslation(frame, DESIGN_FIT_AREA);
  return `translate(${translation.x}px, ${translation.y}px) scale(${frame.scale})`;
};

const formatWrapperTransform = ({ translate, scale, contentOffset }: ChildWrapperTransform): string =>
  `translate(${translate.x}, ${translate.y}) scale(${scale}) translate(${contentOffset.x}, ${contentOffset.y})`;

const cameraRuleCss = ({ targetId, frame }: CameraRule): string => `
          #master-svg:has(#${targetId}:target) #camera {
            transform: ${formatCameraTransform(frame)};
          }
        `;

/**
 * While a child is the target, the diagram it sits in (and every diagram around that) keeps only the
 * wrapper that leads to the target: its own nodes, edges and boundaries, which the camera has
 * zoomed past, fade out once the zoom is under way and are hidden when it ends. Anything left of
 * them would show around the child wherever the window is not 3:2, and their links would stay
 * reachable by Tab. The wrapper that leads to the target is explicitly visible (see below), so
 * it shows through its hidden parent.
 *
 * A nested child stays transparent and inert over its parent node, so the node's label shows,
 * until it is the target or holds it: then it fades in once the camera is under way, and fades out
 * quickly when the target leaves it. Its anchors are live only while no enclosing child is hidden
 * (the last rule outranks the reveal rule).
 */
/** Mermaid's C4 edge labels have no class, only this default fill; a C4 text colour change would need this updated. */
const C4_EDGE_LABEL = 'text[fill="#444444"]';

function baseCss(plan: PresentationPlan): string {
  return `
    body { margin: 0; overflow: hidden; background: ${GROUND}; }
    #master-svg { width: 100%; height: 100%; background: ${GROUND}; }
    #camera {
      transition: transform 1s cubic-bezier(0.25, 1, 0.5, 1);
      transform-origin: 0 0;
      transform: ${formatCameraTransform(plan.rootCamera)};
    }
    #camera ${C4_EDGE_LABEL} {
      paint-order: stroke;
      stroke: ${GROUND};
      stroke-width: 3px;
      stroke-linejoin: round;
    }
    .child-diagram {
      opacity: 0;
      visibility: hidden;
      transition: opacity 0.4s ease, visibility 0s linear 0.4s;
      pointer-events: none;
    }
    .child-diagram * {
      pointer-events: none;
    }
    .child-diagram-backdrop,
    .child-diagram-cover {
      pointer-events: none;
    }
    .child-diagram:target,
    .child-diagram:has(:target) {
      opacity: 1;
      visibility: visible;
      transition: opacity 0.35s ease 0.05s, visibility 0s;
    }
    .child-diagram:target a,
    .child-diagram:target a *,
    .child-diagram:has(:target) a,
    .child-diagram:has(:target) a * {
      pointer-events: all;
    }
    .child-diagram:not(:target):not(:has(:target)) a,
    .child-diagram:not(:target):not(:has(:target)) a * {
      pointer-events: none;
    }
    .diagram-group > :not(.child-diagram),
    .child-diagram > :not(.child-diagram) {
      transition: opacity 0.3s ease, visibility 0s;
    }
    #master-svg:has(.child-diagram:target) .diagram-group > :not(.child-diagram),
    #master-svg:has(.child-diagram:target) .child-diagram:has(:target) > :not(.child-diagram) {
      opacity: 0;
      visibility: hidden;
      transition: opacity 0.5s ease 0.5s, visibility 0s linear 1s;
    }
    a { cursor: pointer; }
    a:hover > g > rect, a:hover > g > polygon, a:hover > g > circle,
    a:hover > g > g.label-container > :is(path, rect, polygon, circle) {
      stroke: ${ACCENT} !important;
      stroke-width: 4px !important;
      vector-effect: non-scaling-stroke;
    }
    a:focus-visible { outline: none; }
    a:focus-visible > g > rect, a:focus-visible > g > polygon, a:focus-visible > g > circle,
    a:focus-visible > g > g.label-container > :is(path, rect, polygon, circle) {
      stroke: ${ACCENT} !important;
      stroke-width: 4px !important;
      vector-effect: non-scaling-stroke;
    }
    ${plan.cameraRules.map(cameraRuleCss).join('\n')}
    #master-svg > a[href="#"], .nav-title {
      opacity: 0;
      visibility: hidden;
      pointer-events: none;
      transition: opacity 0.3s ease, visibility 0s linear 0.3s;
    }
    #master-svg:has(.child-diagram:target) > a[href="#"] {
      opacity: 1;
      visibility: visible;
      pointer-events: all;
      transition: opacity 0.3s ease, visibility 0s;
    }
    .nav-reset-hit {
      fill: transparent;
      transition: fill 0.15s ease;
    }
    .nav-reset-icon {
      fill: none;
      stroke: ${NAV_ICON};
      stroke-width: 1.75px;
      stroke-linecap: round;
      stroke-linejoin: round;
      transition: stroke 0.15s ease;
    }
    #master-svg > a[href="#"]:hover .nav-reset-hit { fill: ${ACCENT_TINT}; }
    #master-svg > a[href="#"]:hover .nav-reset-icon,
    #master-svg > a[href="#"]:focus-visible .nav-reset-icon { stroke: ${ACCENT}; }
    #master-svg > a[href="#"]:focus-visible { outline: none; }
    #master-svg > a[href="#"]:focus-visible .nav-reset-hit {
      fill: ${ACCENT_TINT};
      stroke: ${ACCENT};
      stroke-width: 2px;
      vector-effect: non-scaling-stroke;
    }
    .nav-title > rect {
      fill: rgba(255, 255, 255, 0.94);
      stroke: ${NAV_BORDER};
      stroke-width: 1px;
    }
    .nav-title line { stroke: ${NAV_BORDER}; stroke-width: 1px; }
    .nav-title text {
      font-family: ${FONT};
      font-size: ${NAV_FONT_SIZE}px;
      font-weight: 500;
      fill: ${NAV_TEXT_MUTED};
    }
    .nav-title .crumb-current { font-weight: 700; fill: ${NAV_TEXT}; }
    .nav-title .crumb-separator { fill: ${NAV_SEPARATOR}; }
    .nav-title a:hover tspan {
      fill: ${ACCENT};
      text-decoration: underline;
    }
    .nav-title a:focus-visible { outline: none; }
    .nav-title a:focus-visible tspan {
      fill: ${ACCENT};
      text-decoration: underline;
      text-decoration-thickness: 2px;
      text-underline-offset: 3px;
    }
    @media ${NARROW_WINDOW} { .nav-wide, .nav-wide a { ${HIDDEN_VARIANT} } }
    @media not all and ${NARROW_WINDOW} { .nav-narrow, .nav-narrow a { ${HIDDEN_VARIANT} } }
    ${plan.cameraRules.map(titleRuleCss).join('\n')}
    ${portraitNavCss()}
    @media (prefers-reduced-motion: reduce) {
      #camera,
      .diagram-group > :not(.child-diagram),
      .child-diagram > :not(.child-diagram),
      #master-svg:has(.child-diagram:target) .diagram-group > :not(.child-diagram),
      #master-svg:has(.child-diagram:target) .child-diagram:has(:target) > :not(.child-diagram),
      .child-diagram,
      .child-diagram:target,
      .child-diagram:has(:target),
      #master-svg > a[href="#"],
      #master-svg:has(.child-diagram:target) > a[href="#"],
      .nav-reset-hit,
      .nav-reset-icon {
        transition: none;
      }
      .nav-title {
        transition: none !important;
      }
    }
  `;
}

const NAV_FONT_SIZE = 15;

/**
 * The navigation bar: a pill in the top-left corner of the design space, centred in the chrome band
 * the cameras keep clear, holding a back button and the title. The design space stays at the top of
 * the window except on tall windows.
 */
const NAV_HEIGHT = 40;
const NAV_MARGIN = (CHROME_BAND_HEIGHT - NAV_HEIGHT) / 2;
const NAV_BAR = {
  x: NAV_MARGIN,
  y: NAV_MARGIN,
  height: NAV_HEIGHT,
  buttonInset: 4,
  titleX: 67,
  endPadding: 18
} as const;

/** The smallest height, in screen pixels, the pill and its back button are drawn at. */
const MIN_NAV_SCREEN_HEIGHT = 44;
/** Narrowest window the pill is sized for; narrower ones draw it a little smaller. */
const NARROWEST_WINDOW = 320;
/** Width ratio of consecutive window-width tiers: within one, the pill stays between 44 and 53px. */
const NAV_TIER_RATIO = 1.2;

/** Design units between the lifted pill and the design space, at k = 1. */
const PORTRAIT_NAV_GAP = 8;
/** How far a pill scaled from the origin moves up to sit PORTRAIT_NAV_GAP above the design space. */
const NAV_PORTRAIT_LIFT = NAV_BAR.y + NAV_BAR.height + PORTRAIT_NAV_GAP;

/**
 * Tall windows letterbox the design space: it is scaled to the window width and centred, so the
 * pill, drawn in design units, would be about 13px high on a phone. In windows no wider than they
 * are tall, the pill is therefore drawn k times larger and lifted into the letterbox above the
 * design space, its bottom edge PORTRAIT_NAV_GAP design units (times k) above it. The letterbox
 * has room for it: it is at least a sixth of the window width, and the pill is 44 to 53px high
 * (square windows narrower than about 380px clip a few pixels of it). k steps down with the window
 * width (see NAV_TIER_RATIO), from the factor that draws the pill 44px high at the narrow end of
 * its tier to 1 from 1200px, where the design space is drawn at its own size. The cameras' chrome
 * band is not involved: the pill is outside the design space.
 */
function portraitNavCss(): string {
  const navTransform = (k: number): string =>
    `.nav-title, #master-svg > a[href="#"] { transform: translateY(${-NAV_PORTRAIT_LIFT * k}px) scale(${k}); }`;
  const rules = [`@media (max-aspect-ratio: 1/1) { ${navTransform(1)} }`];
  let upper = DESIGN_VIEWPORT.width;
  while (upper > NARROWEST_WINDOW) {
    const lower = Math.max(NARROWEST_WINDOW, Math.floor(upper / NAV_TIER_RATIO));
    const k = Math.ceil((MIN_NAV_SCREEN_HEIGHT * DESIGN_VIEWPORT.width) / (NAV_HEIGHT * lower) / 0.05) / 20;
    const widths =
      lower > NARROWEST_WINDOW
        ? `(min-width: ${lower}px) and (max-width: ${upper - 1}px)`
        : `(max-width: ${upper - 1}px)`;
    rules.push(`@media (max-aspect-ratio: 1/1) and ${widths} { ${navTransform(k)} }`);
    upper = lower;
  }
  return rules.join('\n    ');
}

/**
 * A round back button at the left end of the navigation bar, shown only while a child diagram is
 * the target. The invisible rect before it makes the whole left end of the pill, as high as the
 * pill, the tap target.
 */
const BUTTON_ORIGIN = { x: NAV_BAR.x + NAV_BAR.buttonInset, y: NAV_BAR.y + NAV_BAR.buttonInset };
const RESET_BUTTON = `
    <a href="#">
      <title>Back to overview</title>
      <rect x="${NAV_BAR.x}" y="${NAV_BAR.y}" width="${NAV_BAR.titleX - 10 - NAV_BAR.x}" height="${NAV_BAR.height}" rx="${NAV_BAR.height / 2}" fill="transparent" />
      <rect class="nav-reset-hit" x="${BUTTON_ORIGIN.x}" y="${BUTTON_ORIGIN.y}" width="32" height="32" rx="16" />
      <path class="nav-reset-icon" transform="translate(${BUTTON_ORIGIN.x}, ${BUTTON_ORIGIN.y})" d="M18.5 10.5 L13 16 L18.5 21.5" />
    </a>
  `;

const escapeXml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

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

/** Measures for `fitTrail`: crumbs as drawn, the separator as estimated. */
const measureCrumb = (text: string, isCurrent?: boolean): number =>
  isCurrent === undefined ? estimatedTextWidth(text) : crumbWidth(text, isCurrent);

/**
 * The widest the pill may be, in design units. Portrait windows draw it k times larger, with k up to
 * 4.15 at 320px, so its right edge at (x + width) * k stays inside the window while width <= 1200 /
 * k - x = 275 at the narrowest; windows under NARROW_WINDOW_MAX get the narrow pill. The wide one
 * stays inside from 600px up (k <= 2.3, so width <= 507).
 */
const WIDE_PILL_MAX = 480;
const NARROW_PILL_MAX = 260;
const NARROW_WINDOW_MAX = 599;
const NARROW_WINDOW = `(max-aspect-ratio: 1/1) and (max-width: ${NARROW_WINDOW_MAX}px)`;
/** Hides a pill variant from paint, focus and pointer even where a target rule shows its pill. */
const HIDDEN_VARIANT = 'visibility: hidden !important; pointer-events: none !important;';

const pillTextMax = (pillMax: number): number => pillMax - (NAV_BAR.titleX - NAV_BAR.x) - NAV_BAR.endPadding;

/** Narrowest tap target, in design units, a link crumb is given; 40 units draw at 44px or more. */
const MIN_CRUMB_HIT_WIDTH = NAV_BAR.height;
const DIVIDER_X = NAV_BAR.titleX - 10;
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
function hitBounds(placed: readonly PlacedCrumb[]): HitBounds[] {
  let left = DIVIDER_X;
  return placed.slice(0, -1).map(({ separatorX }, index) => {
    const right = Math.min(placed[index + 1].start, Math.max(separatorX, left + MIN_CRUMB_HIT_WIDTH));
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
  const placed = placeCrumbs(crumbs);
  const bounds = hitBounds(placed);
  const width = placed[placed.length - 1].end - x + endPadding;
  const separators = placed
    .slice(0, -1)
    .map(
      ({ separatorX }) =>
        `<text class="crumb-separator" x="${separatorX}" y="${TEXT_BASELINE_Y}" text-anchor="middle">/</text>`
    )
    .join('');
  const trail = placed.map((crumb, index) => crumbElement(crumb, bounds[index])).join('');
  return (
    `<g class="${classes}">` +
    `<title>${escapeXml(fullTrail)}</title>` +
    `<rect x="${x}" y="${y}" width="${Math.round(width)}" height="${height}" rx="${height / 2}" />` +
    `<line x1="${DIVIDER_X}" y1="${y + 11}" x2="${DIVIDER_X}" y2="${y + height - 11}" />` +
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
const titleElements = (plan: PresentationPlan): string =>
  plan.cameraRules
    .map((rule, index) => {
      const trail = buildTrail(plan, rule.targetId);
      const fullTrail = trail.map((entry) => entry.name).join(CRUMB_SEPARATOR);
      const wide = fitTrail(trail, pillTextMax(WIDE_PILL_MAX), measureCrumb);
      const narrow = fitTrail(trail, pillTextMax(NARROW_PILL_MAX), measureCrumb);
      const base = `nav-title nav-title-${index}`;
      if (JSON.stringify(wide) === JSON.stringify(narrow)) return pillElement(base, wide, fullTrail);
      return pillElement(`${base} nav-wide`, wide, fullTrail) + pillElement(`${base} nav-narrow`, narrow, fullTrail);
    })
    .join('');

const titleRuleCss = ({ targetId }: CameraRule, index: number): string =>
  `#master-svg:has(#${targetId}:target) .nav-title-${index} {
      opacity: 1;
      visibility: visible;
      transition: opacity 0.3s ease, visibility 0s;
    }
    #master-svg:has(#${targetId}:target) .nav-title-${index} a { pointer-events: all; }`;

/** Applies a presentation plan to the parsed diagram documents and serializes the master SVG. */
export class SvgPresentationEmitter implements PresentationEmitter<CheerioParsedDiagrams> {
  emit(parsed: CheerioParsedDiagrams, plan: PresentationPlan): string {
    const documentOf = (name: string): DiagramDocument => {
      const document = parsed.documents.get(name);
      if (!document) throw new Error(`Diagram "${name}" was not parsed.`);
      return document;
    };

    const diagramNameOf = new Map<string, string>([
      ['', plan.title], // the link back to the root view
      ...plan.cameraRules.map((rule): [string, string] => [rule.targetId, rule.diagramName])
    ]);
    for (const step of plan.steps) {
      this.applyStep(step, documentOf, diagramNameOf);
    }

    const { width, height } = DESIGN_VIEWPORT;
    const finalSvg = cheerio.load(
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" id="master-svg" xml:lang="en" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" width="100%" height="100%"></svg>`,
      { xmlMode: true }
    );

    const masterSvg = finalSvg('#master-svg');
    masterSvg.append(finalSvg(`<title>${escapeXml(plan.title)}</title>`));

    const style = finalSvg('<style></style>');
    style.text(baseCss(plan));
    masterSvg.append(style);

    const camera = finalSvg('<g id="camera"></g>');
    camera.append(documentOf(plan.rootName).root);
    masterSvg.append(camera);

    masterSvg.append(finalSvg(titleElements(plan)));
    masterSvg.append(finalSvg(RESET_BUTTON));

    return finalSvg.html();
  }

  private applyStep(
    step: PlanStep,
    documentOf: (name: string) => DiagramDocument,
    diagramNameOf: ReadonlyMap<string, string>
  ): void {
    if (step.kind === 'anchor') {
      const document = documentOf(step.diagramName);
      const node = document.$(document.nodeElements[step.nodeIndex]);
      const label = `Open ${escapeXml(diagramNameOf.get(step.targetId) ?? step.targetId)} diagram`;
      node.wrap(document.$(`<a href="#${step.targetId}"></a>`));
      node.parent().prepend(`<title>${label}</title>`);
      return;
    }
    this.appendChildWrapper(step, documentOf(step.parentName), documentOf(step.childName));
  }

  /**
   * Copies the child diagram, as it stands now, over its own backdrop into a positioned wrapper inside
   * the parent, with the whole node covered behind it.
   */
  private appendChildWrapper(step: ChildWrapperStep, parent: DiagramDocument, child: DiagramDocument): void {
    const { backdrop, cover } = step;
    const childWrapper = parent.$(
      `<g id="${step.targetId}" class="child-diagram" transform="${formatWrapperTransform(step.transform)}"></g>`
    );
    childWrapper.append(
      parent.$(
        `<rect class="child-diagram-cover" x="${cover.x}" y="${cover.y}" width="${cover.width}" height="${cover.height}" fill="${GROUND}"></rect>`
      )
    );
    childWrapper.append(
      parent.$(
        `<rect class="child-diagram-backdrop" x="${backdrop.x}" y="${backdrop.y}" width="${backdrop.width}" height="${backdrop.height}" fill="${GROUND}"></rect>`
      )
    );
    childWrapper.append(child.root.contents().clone());
    parent.root.append(childWrapper);
  }
}

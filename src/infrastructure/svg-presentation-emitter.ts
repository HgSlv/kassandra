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
import { ACCENT, ACCENT_TINT, FONT, GROUND } from './diagram-palette';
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
function baseCss(plan: PresentationPlan): string {
  return `
    body { margin: 0; overflow: hidden; background: ${GROUND}; }
    #master-svg { width: 100%; height: 100%; background: ${GROUND}; }
    #camera {
      transition: transform 1s cubic-bezier(0.25, 1, 0.5, 1);
      transform-origin: 0 0;
      transform: ${formatCameraTransform(plan.rootCamera)};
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
      pointer-events: none;
      transition: opacity 0.3s ease;
    }
    #master-svg > a[href="#"] {
      visibility: hidden;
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
      stroke: #6b6b80;
      stroke-width: 1.75px;
      stroke-linecap: round;
      stroke-linejoin: round;
      transition: stroke 0.15s ease;
    }
    #master-svg > a[href="#"]:hover .nav-reset-hit { fill: ${ACCENT_TINT}; }
    #master-svg > a[href="#"]:hover .nav-reset-icon { stroke: ${ACCENT}; }
    #master-svg > a[href="#"]:focus-visible { outline: none; }
    #master-svg > a[href="#"]:focus-visible .nav-reset-hit {
      fill: ${ACCENT_TINT};
      stroke: ${ACCENT};
      stroke-width: 2px;
      vector-effect: non-scaling-stroke;
    }
    .nav-title rect {
      fill: rgba(255, 255, 255, 0.94);
      stroke: #e2e2ea;
      stroke-width: 1px;
    }
    .nav-title line { stroke: #e2e2ea; stroke-width: 1px; }
    .nav-title text {
      font-family: ${FONT};
      font-size: ${NAV_FONT_SIZE}px;
      font-weight: 600;
      fill: #3a3a4c;
    }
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
      .nav-title,
      #master-svg > a[href="#"],
      #master-svg:has(.child-diagram:target) > a[href="#"],
      .nav-reset-hit,
      .nav-reset-icon {
        transition: none;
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
 * A generous estimate of the title's width in the system UI font: SVG cannot size the pill to its
 * text, and the end padding absorbs the difference between fonts.
 */
const estimatedTitleWidth = (title: string): number =>
  NAV_FONT_SIZE *
  Array.from(title).reduce((em, char) => {
    if (/[ilj.,:;'|!\s]/.test(char)) return em + 0.3;
    if (/[frt\-()]/.test(char)) return em + 0.4;
    if (/[mwMW]/.test(char)) return em + 0.88;
    if (/[A-Z]/.test(char)) return em + 0.7;
    return em + 0.6;
  }, 0);

/**
 * The navigation bar of every zoom target: a pill behind the back button holding the target's
 * title, shown while that target is selected.
 */
const titleElements = (rules: readonly CameraRule[]): string =>
  rules
    .map((rule, index) => {
      const { x, y, height, titleX, endPadding } = NAV_BAR;
      const width = titleX - x + estimatedTitleWidth(rule.diagramName) + endPadding;
      const dividerX = titleX - 10;
      return (
        `<g class="nav-title nav-title-${index}">` +
        `<rect x="${x}" y="${y}" width="${Math.round(width)}" height="${height}" rx="${height / 2}" />` +
        `<line x1="${dividerX}" y1="${y + 11}" x2="${dividerX}" y2="${y + height - 11}" />` +
        `<text x="${titleX}" y="${y + height / 2 + 5}">${escapeXml(rule.diagramName)}</text>` +
        `</g>`
      );
    })
    .join('');

const titleRuleCss = ({ targetId }: CameraRule, index: number): string =>
  `#master-svg:has(#${targetId}:target) .nav-title-${index} { opacity: 1; }`;

/** Applies a presentation plan to the parsed diagram documents and serializes the master SVG. */
export class SvgPresentationEmitter implements PresentationEmitter<CheerioParsedDiagrams> {
  emit(parsed: CheerioParsedDiagrams, plan: PresentationPlan): string {
    const documentOf = (name: string): DiagramDocument => {
      const document = parsed.documents.get(name);
      if (!document) throw new Error(`Diagram "${name}" was not parsed.`);
      return document;
    };

    const diagramNameOf = new Map(plan.cameraRules.map((rule) => [rule.targetId, rule.diagramName]));
    for (const step of plan.steps) {
      this.applyStep(step, documentOf, diagramNameOf);
    }

    const { width, height } = DESIGN_VIEWPORT;
    const finalSvg = cheerio.load(
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" id="master-svg" xml:lang="en" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" width="100%" height="100%"></svg>`,
      { xmlMode: true }
    );

    const masterSvg = finalSvg('#master-svg');
    masterSvg.append(finalSvg(`<title>${escapeXml(plan.rootName)}</title>`));

    const style = finalSvg('<style></style>');
    style.text(baseCss(plan));
    masterSvg.append(style);

    const camera = finalSvg('<g id="camera"></g>');
    camera.append(documentOf(plan.rootName).root);
    masterSvg.append(camera);

    masterSvg.append(finalSvg(titleElements(plan.cameraRules)));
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

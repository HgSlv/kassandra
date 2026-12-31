import { DESIGN_VIEWPORT, PORTRAIT_MAX_ASPECT, PORTRAIT_NAV_TOP, PresentationPlan } from '../../domain';
import {
  ACCENT,
  ACCENT_TINT,
  FONT,
  NAV_BORDER,
  NAV_FILL,
  NAV_ICON,
  NAV_SEPARATOR,
  NAV_TEXT,
  NAV_TEXT_MUTED
} from '../theme';
import { NARROW_WINDOW_MAX, NAV_BAR, NAV_FONT_SIZE, pillClass } from './navigation-bar';
import { presentationWhileTargeted } from './target-selector';

export const PORTRAIT_CAMERA_WINDOW = `(max-aspect-ratio: ${PORTRAIT_MAX_ASPECT.width}/${PORTRAIT_MAX_ASPECT.height})`;

const MIN_PILL_SCREEN_PX = 44;
/** Narrower windows draw the pill a little smaller than the minimum. */
const NARROWEST_WINDOW_PX = 320;
/** Within a tier the pill stays between 44 and 53px high. */
const TIER_WIDTH_RATIO = 1.2;

const GAP_ABOVE_DESIGN_SPACE = 8;
/** Scaling is from the origin, so the lift grows with the scale. */
const LIFT_ABOVE_DESIGN_SPACE = NAV_BAR.y + NAV_BAR.height + GAP_ABOVE_DESIGN_SPACE;

const roundUpToTwentieth = (scale: number): number => Math.ceil(scale / 0.05) / 20;

const NAVIGATION_SELECTOR = '#master-svg > a[href="#"], .nav-title';

/** Tall windows shrink the design space until a phone would draw the pill 13px high, so it is enlarged. */
function portraitNavCss(): string {
  const liftAndScale = (portraitScale: number): string =>
    `${NAVIGATION_SELECTOR} { transform: translateY(var(--nav-top, ${-LIFT_ABOVE_DESIGN_SPACE * portraitScale}px)) scale(${portraitScale}); }`;
  const rules = [
    `@media ${PORTRAIT_CAMERA_WINDOW} { ${NAVIGATION_SELECTOR} { --nav-top: ${PORTRAIT_NAV_TOP}px; } }`,
    `@media (max-aspect-ratio: 1/1) { ${liftAndScale(1)} }`
  ];
  let tierMaxWidth = DESIGN_VIEWPORT.width;
  while (tierMaxWidth > NARROWEST_WINDOW_PX) {
    const tierMinWidth = Math.max(NARROWEST_WINDOW_PX, Math.floor(tierMaxWidth / TIER_WIDTH_RATIO));
    const portraitScale = roundUpToTwentieth(
      (MIN_PILL_SCREEN_PX * DESIGN_VIEWPORT.width) / (NAV_BAR.height * tierMinWidth)
    );
    const widths =
      tierMinWidth > NARROWEST_WINDOW_PX
        ? `(min-width: ${tierMinWidth}px) and (max-width: ${tierMaxWidth - 1}px)`
        : `(max-width: ${tierMaxWidth - 1}px)`;
    rules.push(`@media (max-aspect-ratio: 1/1) and ${widths} { ${liftAndScale(portraitScale)} }`);
    tierMaxWidth = tierMinWidth;
  }
  return rules.join('\n    ');
}

const NARROW_WINDOW = `(max-aspect-ratio: 1/1) and (max-width: ${NARROW_WINDOW_MAX}px)`;
/** `!important` outranks the target rule that shows the pill. */
const HIDDEN_VARIANT = 'visibility: hidden !important; pointer-events: none !important;';

const showPillForTargetCss = (targetNumber: number, targetCount: number): string =>
  `${presentationWhileTargeted(targetNumber, targetCount)} .${pillClass(targetNumber)} {
      opacity: 1;
      visibility: visible;
      transition: opacity 0.3s ease, visibility 0s;
    }
    ${presentationWhileTargeted(targetNumber, targetCount)} .${pillClass(targetNumber)} a { pointer-events: all; }`;

const hiddenUntilTargetedCss = `${NAVIGATION_SELECTOR} {
      opacity: 0;
      visibility: hidden;
      pointer-events: none;
      transition: opacity 0.3s ease, visibility 0s linear 0.3s;
    }`;

const resetButtonCss = `#master-svg:has(.child-diagram:target) > a[href="#"] {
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
    }`;

const breadcrumbPillCss = `.nav-title > rect {
      fill: ${NAV_FILL};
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
    }`;

export const navigationBarCss = (plan: PresentationPlan): string => `${hiddenUntilTargetedCss}
    ${resetButtonCss}
    ${breadcrumbPillCss}
    @media ${NARROW_WINDOW} { .nav-wide, .nav-wide a { ${HIDDEN_VARIANT} } }
    @media not all and ${NARROW_WINDOW} { .nav-narrow, .nav-narrow a { ${HIDDEN_VARIANT} } }
    ${plan.cameraRules.map((_, targetNumber) => showPillForTargetCss(targetNumber, plan.cameraRules.length)).join('\n')}
    ${portraitNavCss()}`;

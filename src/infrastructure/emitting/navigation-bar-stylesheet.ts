import { CameraRule, DESIGN_VIEWPORT, PresentationPlan } from '../../domain';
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
import { NARROW_WINDOW_MAX, NAV_BAR, NAV_FONT_SIZE, NAV_HEIGHT, pillClass } from './navigation-bar';

/** The smallest height, in screen pixels, the pill and its back button are drawn at. */
const MIN_NAV_SCREEN_HEIGHT = 44;
/** Narrowest window the pill is sized for; narrower ones draw it a little smaller. */
const NARROWEST_WINDOW = 320;
/** Width ratio of consecutive window-width tiers: within one, the pill stays between 44 and 53px. */
const NAV_TIER_RATIO = 1.2;

/** Design units between the lifted pill and the design space, before the pill is scaled. */
const PORTRAIT_NAV_GAP = 8;
/** How far a pill scaled from the origin moves up to sit PORTRAIT_NAV_GAP above the design space. */
const NAV_PORTRAIT_LIFT = NAV_BAR.y + NAV_BAR.height + PORTRAIT_NAV_GAP;

const roundUpToTwentieth = (scale: number): number => Math.ceil(scale / 0.05) / 20;

/**
 * Tall windows scale the design space down to their width, which would draw the pill about 13px high
 * on a phone. So in windows no wider than they are tall, the pill is drawn `portraitScale` times
 * larger, in the empty space above the design space, where the cameras need not keep clear of it.
 * Square windows narrower than about 380px clip a few pixels of it.
 */
function portraitNavCss(): string {
  const liftAndScale = (portraitScale: number): string =>
    `.nav-title, #master-svg > a[href="#"] { transform: translateY(${-NAV_PORTRAIT_LIFT * portraitScale}px) scale(${portraitScale}); }`;
  const rules = [`@media (max-aspect-ratio: 1/1) { ${liftAndScale(1)} }`];
  let tierMaxWidth = DESIGN_VIEWPORT.width;
  while (tierMaxWidth > NARROWEST_WINDOW) {
    const tierMinWidth = Math.max(NARROWEST_WINDOW, Math.floor(tierMaxWidth / NAV_TIER_RATIO));
    const portraitScale = roundUpToTwentieth(
      (MIN_NAV_SCREEN_HEIGHT * DESIGN_VIEWPORT.width) / (NAV_HEIGHT * tierMinWidth)
    );
    const widths =
      tierMinWidth > NARROWEST_WINDOW
        ? `(min-width: ${tierMinWidth}px) and (max-width: ${tierMaxWidth - 1}px)`
        : `(max-width: ${tierMaxWidth - 1}px)`;
    rules.push(`@media (max-aspect-ratio: 1/1) and ${widths} { ${liftAndScale(portraitScale)} }`);
    tierMaxWidth = tierMinWidth;
  }
  return rules.join('\n    ');
}

const NARROW_WINDOW = `(max-aspect-ratio: 1/1) and (max-width: ${NARROW_WINDOW_MAX}px)`;
/** Hides a pill variant from paint, focus and pointer even where a target rule shows its pill. */
const HIDDEN_VARIANT = 'visibility: hidden !important; pointer-events: none !important;';

const showPillForTargetCss = ({ targetId }: CameraRule, index: number): string =>
  `#master-svg:has(#${targetId}:target) .${pillClass(index)} {
      opacity: 1;
      visibility: visible;
      transition: opacity 0.3s ease, visibility 0s;
    }
    #master-svg:has(#${targetId}:target) .${pillClass(index)} a { pointer-events: all; }`;

const hiddenUntilTargetedCss = `#master-svg > a[href="#"], .nav-title {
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

/** The CSS of the navigation pill and its back button, as rules to place in the presentation's stylesheet. */
export const navigationBarCss = (plan: PresentationPlan): string => `${hiddenUntilTargetedCss}
    ${resetButtonCss}
    ${breadcrumbPillCss}
    @media ${NARROW_WINDOW} { .nav-wide, .nav-wide a { ${HIDDEN_VARIANT} } }
    @media not all and ${NARROW_WINDOW} { .nav-narrow, .nav-narrow a { ${HIDDEN_VARIANT} } }
    ${plan.cameraRules.map(showPillForTargetCss).join('\n')}
    ${portraitNavCss()}`;

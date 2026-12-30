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
import { NAV_BAR, NAV_FONT_SIZE, NAV_HEIGHT } from './navigation-bar';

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
 * its tier to 1 from 1200px, where the design space is drawn at its own size. The cameras' nav
 * band is not involved: the pill is outside the design space.
 */
function portraitNavCss(): string {
  const navTransform = (k: number): string =>
    `.nav-title, #master-svg > a[href="#"] { transform: translateY(${-NAV_PORTRAIT_LIFT * k}px) scale(${k}); }`;
  const rules = [`@media (max-aspect-ratio: 1/1) { ${navTransform(1)} }`];
  let tierMaxWidth = DESIGN_VIEWPORT.width;
  while (tierMaxWidth > NARROWEST_WINDOW) {
    const tierMinWidth = Math.max(NARROWEST_WINDOW, Math.floor(tierMaxWidth / NAV_TIER_RATIO));
    const k = Math.ceil((MIN_NAV_SCREEN_HEIGHT * DESIGN_VIEWPORT.width) / (NAV_HEIGHT * tierMinWidth) / 0.05) / 20;
    const widths =
      tierMinWidth > NARROWEST_WINDOW
        ? `(min-width: ${tierMinWidth}px) and (max-width: ${tierMaxWidth - 1}px)`
        : `(max-width: ${tierMaxWidth - 1}px)`;
    rules.push(`@media (max-aspect-ratio: 1/1) and ${widths} { ${navTransform(k)} }`);
    tierMaxWidth = tierMinWidth;
  }
  return rules.join('\n    ');
}

/** Windows this wide or narrower get the narrow pill. */
const NARROW_WINDOW_MAX = 599;
const NARROW_WINDOW = `(max-aspect-ratio: 1/1) and (max-width: ${NARROW_WINDOW_MAX}px)`;
/** Hides a pill variant from paint, focus and pointer even where a target rule shows its pill. */
const HIDDEN_VARIANT = 'visibility: hidden !important; pointer-events: none !important;';

const showPillForTargetCss = ({ targetId }: CameraRule, index: number): string =>
  `#master-svg:has(#${targetId}:target) .nav-title-${index} {
      opacity: 1;
      visibility: visible;
      transition: opacity 0.3s ease, visibility 0s;
    }
    #master-svg:has(#${targetId}:target) .nav-title-${index} a { pointer-events: all; }`;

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

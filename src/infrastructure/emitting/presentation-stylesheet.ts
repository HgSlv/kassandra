import { cameraTranslation, CameraRule, CameraView, DESIGN_FIT_AREA, PresentationPlan } from '../../domain';
import { ACCENT, GROUND } from '../theme';
import { navigationBarCss } from './navigation-bar-stylesheet';

const formatCameraTransform = (view: CameraView): string => {
  const translation = cameraTranslation(view, DESIGN_FIT_AREA);
  return `translate(${translation.x}px, ${translation.y}px) scale(${view.scale})`;
};

const cameraRuleCss = ({ targetId, view }: CameraRule): string => `
          #master-svg:has(#${targetId}:target) #camera {
            transform: ${formatCameraTransform(view)};
          }
        `;

/** Mermaid's C4 edge labels have no class, only the default fill it hard-codes for them. */
const C4_EDGE_LABEL = 'text[fill="#444444"]';

const cameraCss = (plan: PresentationPlan): string => `#camera {
      transition: transform 1s cubic-bezier(0.25, 1, 0.5, 1);
      transform-origin: 0 0;
      transform: ${formatCameraTransform(plan.rootCamera)};
    }`;

const c4EdgeLabelHaloCss = `#camera ${C4_EDGE_LABEL} {
      paint-order: stroke;
      stroke: ${GROUND};
      stroke-width: 3px;
      stroke-linejoin: round;
    }`;

/**
 * A nested child is transparent and inert, so its node's label shows, until it is or holds the target.
 * The last rule outranks the reveal rule: links inside a child stay inert while an enclosing one is hidden.
 */
const childRevealCss = `.child-diagram {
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
    }`;

/**
 * Hides what the camera has zoomed past, all but the wrapper leading to the target: it would show
 * around the child wherever the window is not 3:2, and its links would stay reachable by Tab.
 */
const zoomedPastDiagramCss = `.diagram-group > :not(.child-diagram),
    .child-diagram > :not(.child-diagram) {
      transition: opacity 0.3s ease, visibility 0s;
    }
    #master-svg:has(.child-diagram:target) .diagram-group > :not(.child-diagram),
    #master-svg:has(.child-diagram:target) .child-diagram:has(:target) > :not(.child-diagram) {
      opacity: 0;
      visibility: hidden;
      transition: opacity 0.5s ease 0.5s, visibility 0s linear 1s;
    }`;

const nodeLinkCss = `a { cursor: pointer; }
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
    }`;

const reducedMotionCss = `@media (prefers-reduced-motion: reduce) {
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
    }`;

/** The whole stylesheet of the presentation; reduced motion comes last because it overrides the rest. */
export const presentationCss = (plan: PresentationPlan): string => `
    body { margin: 0; overflow: hidden; background: ${GROUND}; }
    #master-svg { width: 100%; height: 100%; background: ${GROUND}; }
    ${cameraCss(plan)}
    ${c4EdgeLabelHaloCss}
    ${childRevealCss}
    ${zoomedPastDiagramCss}
    ${nodeLinkCss}
    ${plan.cameraRules.map(cameraRuleCss).join('\n')}
    ${navigationBarCss(plan)}
    ${reducedMotionCss}
  `;

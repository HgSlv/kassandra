import { cameraTranslation, CameraView, CameraViews, PresentationPlan } from '../../domain';
import { ACCENT, GROUND } from '../theme';
import { navigationBarCss } from './navigation-bar-stylesheet';
import { PORTRAIT_CAMERA_WINDOW } from './portrait-camera-window';
import { presentationWhileTargeted } from './target-selector';

const formatCameraTransform = (view: CameraView): string => {
  const translation = cameraTranslation(view);
  return `translate(${translation.x}px, ${translation.y}px) scale(${view.scale})`;
};

const targetCamerasCss = ({ cameraRules }: PresentationPlan, orientation: keyof CameraViews): string =>
  cameraRules
    .map(
      ({ views }, targetNumber) => `
          ${presentationWhileTargeted(targetNumber, cameraRules.length)} #camera {
            transform: ${formatCameraTransform(views[orientation])};
          }
        `
    )
    .join('\n');

/** Mermaid's C4 edge labels have no class, only the default fill it hard-codes for them. */
const C4_EDGE_LABEL = 'text[fill="#444444"]';

const cameraCss = (plan: PresentationPlan): string => `#camera {
      transition: transform 1s cubic-bezier(0.25, 1, 0.5, 1);
      transform-origin: 0 0;
      transform: ${formatCameraTransform(plan.rootViews.landscape)};
    }`;

const portraitCameraCss = (plan: PresentationPlan): string => `@media ${PORTRAIT_CAMERA_WINDOW} {
      #camera { transform: ${formatCameraTransform(plan.rootViews.portrait)}; }
      ${targetCamerasCss(plan, 'portrait')}
    }`;

const c4EdgeLabelHaloCss = `#camera ${C4_EDGE_LABEL} {
      paint-order: stroke;
      stroke: ${GROUND};
      stroke-width: 3px;
      stroke-linejoin: round;
    }`;

/** The last rule outranks the reveal rule: links inside a child stay inert while an enclosing one is hidden. */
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

/** It would show around the child in windows that are not 3:2, and its links would stay reachable by Tab. */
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

const linkedNodeOutlineCss = (state: 'hover' | 'focus-visible'): string =>
  `a:${state} > g > rect, a:${state} > g > polygon, a:${state} > g > circle,
    a:${state} > g > g.label-container > :is(path, rect, polygon, circle) {
      stroke: ${ACCENT} !important;
      stroke-width: 4px !important;
      vector-effect: non-scaling-stroke;
    }`;

const nodeLinkCss = `a { cursor: pointer; }
    ${linkedNodeOutlineCss('hover')}
    a:focus-visible { outline: none; }
    ${linkedNodeOutlineCss('focus-visible')}`;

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

/** Reduced motion comes last because it overrides the rest. */
export const presentationCss = (plan: PresentationPlan): string => `
    body { margin: 0; overflow: hidden; background: ${GROUND}; }
    #master-svg { width: 100%; height: 100%; background: ${GROUND}; }
    ${cameraCss(plan)}
    ${c4EdgeLabelHaloCss}
    ${childRevealCss}
    ${zoomedPastDiagramCss}
    ${nodeLinkCss}
    ${targetCamerasCss(plan, 'landscape')}
    ${portraitCameraCss(plan)}
    ${navigationBarCss(plan)}
    ${reducedMotionCss}
  `;

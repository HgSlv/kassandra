import * as cheerio from 'cheerio';
import { PresentationEmitter } from '../application';
import {
  cameraTranslation,
  CameraRule,
  ChildWrapperStep,
  ChildWrapperTransform,
  DESIGN_FIT_AREA,
  DESIGN_VIEWPORT,
  Frame,
  PlanStep,
  PresentationPlan
} from '../domain';
import { ACCENT, GROUND } from './diagram-palette';
import { escapeXml } from './escape-xml';
import { navCss, navMarkup } from './nav-pill';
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

/** Mermaid's C4 edge labels have no class, only the default fill it hard-codes for them. */
const C4_EDGE_LABEL = 'text[fill="#444444"]';

/**
 * The presentation's stylesheet.
 *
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
    ${navCss(plan)}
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

/** Applies a presentation plan to the parsed diagram documents and serializes the master SVG. */
export class SvgPresentationEmitter implements PresentationEmitter<CheerioParsedDiagrams> {
  emit(parsed: CheerioParsedDiagrams, plan: PresentationPlan): string {
    const documentOf = (name: string): DiagramDocument => {
      const document = parsed.documents.get(name);
      if (!document) throw new Error(`Diagram "${name}" was not parsed.`);
      return document;
    };

    for (const step of plan.steps) {
      this.applyStep(step, documentOf);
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

    masterSvg.append(finalSvg(navMarkup(plan)));

    return finalSvg.html();
  }

  private applyStep(step: PlanStep, documentOf: (name: string) => DiagramDocument): void {
    if (step.kind === 'anchor') {
      const document = documentOf(step.diagramName);
      const node = document.$(document.nodeElements[step.nodeIndex]);
      const label = `Open ${escapeXml(step.targetName)} diagram`;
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

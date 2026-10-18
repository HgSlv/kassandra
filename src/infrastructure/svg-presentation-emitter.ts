import * as cheerio from 'cheerio';
import { PresentationEmitter } from '../application';
import {
  cameraTranslation,
  CameraRule,
  ChildWrapperStep,
  ChildWrapperTransform,
  DESIGN_VIEWPORT,
  Frame,
  PlanStep,
  PresentationPlan
} from '../domain';
import { CheerioParsedDiagrams, DiagramDocument } from './cheerio-svg-parser';

const formatCameraTransform = (frame: Frame): string => {
  const translation = cameraTranslation(frame, DESIGN_VIEWPORT);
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
 * A nested child stays transparent and inert over its parent node, so the node's label shows,
 * until it is the target or holds it: then it fades in once the camera is under way, and fades out
 * quickly when the target leaves it. Its anchors are live only while no enclosing child is hidden
 * (the last rule outranks the reveal rule).
 */
function baseCss(plan: PresentationPlan): string {
  return `
    body { margin: 0; overflow: hidden; background: #f4f4f4; }
    #master-svg { width: 100%; height: 100%; background: #f4f4f4; }
    #camera {
      transition: transform 1s cubic-bezier(0.25, 1, 0.5, 1);
      transform-origin: 0 0;
      transform: ${formatCameraTransform(plan.rootCamera)};
    }
    .child-diagram {
      opacity: 0;
      transition: opacity 0.4s ease;
      pointer-events: none;
    }
    .child-diagram * {
      pointer-events: none;
    }
    .child-diagram-backdrop {
      pointer-events: none;
    }
    .child-diagram:target,
    .child-diagram:has(:target) {
      opacity: 1;
      transition: opacity 0.6s ease 0.35s;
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
    a { cursor: pointer; }
    a:hover > g > rect, a:hover > g > polygon, a:hover > g > circle {
      stroke: #007bff !important;
      stroke-width: 3px !important;
      vector-effect: non-scaling-stroke;
    }
    ${plan.cameraRules.map(cameraRuleCss).join('\n')}
  `;
}

const RESET_BUTTON = `
    <a href="#">
      <g transform="translate(20, 20)">
        <rect width="100" height="40" rx="5" fill="#fff" stroke="#ccc" />
        <text x="50" y="25" text-anchor="middle" font-family="sans-serif" font-size="14">Reset View</text>
      </g>
    </a>
  `;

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
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" id="master-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" width="100%" height="100%"></svg>`,
      { xmlMode: true }
    );

    const masterSvg = finalSvg('#master-svg');

    const style = finalSvg('<style></style>');
    style.text(baseCss(plan));
    masterSvg.append(style);

    const camera = finalSvg('<g id="camera"></g>');
    camera.append(documentOf(plan.rootName).root);
    masterSvg.append(camera);

    masterSvg.append(finalSvg(RESET_BUTTON));

    return finalSvg.html();
  }

  private applyStep(step: PlanStep, documentOf: (name: string) => DiagramDocument): void {
    if (step.kind === 'anchor') {
      const document = documentOf(step.diagramName);
      const node = document.$(document.nodeElements[step.nodeIndex]);
      node.wrap(document.$(`<a href="#${step.targetId}"></a>`));
      return;
    }
    this.appendChildWrapper(step, documentOf(step.parentName), documentOf(step.childName));
  }

  /** Copies the child diagram, as it stands now, over its own backdrop into a positioned wrapper inside the parent. */
  private appendChildWrapper(step: ChildWrapperStep, parent: DiagramDocument, child: DiagramDocument): void {
    const { backdrop } = step;
    const childWrapper = parent.$(
      `<g id="${step.targetId}" class="child-diagram" transform="${formatWrapperTransform(step.transform)}"></g>`
    );
    childWrapper.append(
      parent.$(
        `<rect class="child-diagram-backdrop" x="${backdrop.x}" y="${backdrop.y}" width="${backdrop.width}" height="${backdrop.height}" fill="#ffffff"></rect>`
      )
    );
    childWrapper.append(child.root.contents().clone());
    parent.root.append(childWrapper);
  }
}

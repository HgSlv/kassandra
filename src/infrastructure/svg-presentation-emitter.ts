import * as cheerio from 'cheerio';
import type { Cheerio, CheerioAPI } from 'cheerio';
import type { AnyNode } from 'domhandler';
import { PresentationEmitter } from '../application';
import {
  cameraTranslation,
  CameraRule,
  ChildWrapperStep,
  ChildWrapperTransform,
  DESIGN_VIEWPORT,
  Frame,
  isConnectorWithinBounds,
  OverlaySpec,
  PlanStep,
  PresentationPlan
} from '../domain';
import { CheerioParsedDiagrams, DiagramDocument, toShapeData } from './cheerio-svg-parser';

const formatCameraTransform = (frame: Frame): string => {
  const translation = cameraTranslation(frame, DESIGN_VIEWPORT);
  return `translate(${translation.x}px, ${translation.y}px) scale(${frame.scale})`;
};

const formatWrapperTransform = ({ translate, scale, contentOffset }: ChildWrapperTransform): string =>
  contentOffset
    ? `translate(${translate.x}, ${translate.y}) scale(${scale}) translate(${contentOffset.x}, ${contentOffset.y})`
    : `translate(${translate.x}, ${translate.y}) scale(${scale})`;

const cameraRuleCss = ({ targetId, frame }: CameraRule): string => `
          #master-svg:has(#${targetId}:target) #camera {
            transform: ${formatCameraTransform(frame)};
          }
        `;

const overlayRuleCss = ({ targetId, overlayId }: OverlaySpec): string => `
      #master-svg:has(#${targetId}:target) #camera {
        opacity: 0;
        pointer-events: none;
      }
      #master-svg:has(#${targetId}:target) #${overlayId} {
        opacity: 1;
        pointer-events: all;
      }
    `;

function baseCss(plan: PresentationPlan): string {
  return `
    body { margin: 0; overflow: hidden; background: #f4f4f4; }
    #master-svg { width: 100%; height: 100%; background: #f4f4f4; }
    #camera {
      transition: transform 1s cubic-bezier(0.25, 1, 0.5, 1);
      transform-origin: 0 0;
      transform: ${formatCameraTransform(plan.rootCamera)};
    }
    .fullscreen-diagram {
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.35s ease;
    }
    .child-diagram {
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.5s;
    }
    .child-diagram * {
      pointer-events: none;
    }
    .child-diagram-backdrop {
      pointer-events: none;
    }
    .child-diagram a,
    .child-diagram a * {
      pointer-events: all;
    }
    .child-diagram:has(:target),
    .child-diagram:target {
      opacity: 1;
      pointer-events: all;
    }
    a { cursor: pointer; }
    a:hover > g > rect, a:hover > g > polygon, a:hover > g > circle {
      stroke: #007bff !important;
      stroke-width: 3px !important;
    }
    ${plan.cameraRules.map(cameraRuleCss).join('\n')}
    ${plan.overlays.map(overlayRuleCss).join('\n')}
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

    for (const overlay of plan.overlays) {
      masterSvg.append(this.overlayGroup(finalSvg, overlay, documentOf(overlay.diagramName)));
    }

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

  /** Copies the child diagram, as it stands now, into a positioned wrapper inside the parent. */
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

  /** A full-screen copy of the diagram as the plan steps left it. */
  private overlayGroup(finalSvg: CheerioAPI, overlay: OverlaySpec, document: DiagramDocument): Cheerio<AnyNode> {
    const { viewBox } = overlay;
    const overlayGroup = finalSvg(`<g id="${overlay.overlayId}" class="fullscreen-diagram"></g>`);
    overlayGroup.append(finalSvg(`<rect x="0" y="0" width="100%" height="100%" fill="#f4f4f4"></rect>`));
    const contentGroup = finalSvg(
      `<svg x="0" y="0" width="100%" height="100%" viewBox="${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}" preserveAspectRatio="xMidYMid meet"></svg>`
    );
    contentGroup.append(document.root.contents().clone());
    if (overlay.simplifyConnections) {
      this.pruneConnectorGroups(finalSvg, contentGroup, overlay);
    }
    overlayGroup.append(contentGroup);
    return overlayGroup;
  }

  /** In connector-heavy groups, keeps only connectors inside the focus area and drops everything else. */
  private pruneConnectorGroups(
    finalSvg: CheerioAPI,
    contentGroup: Cheerio<AnyNode>,
    overlay: OverlaySpec
  ): void {
    contentGroup.children('g').each((_, element) => {
      const group = finalSvg(element);
      const firstChild = group.children().first();
      const firstTag: string | undefined = firstChild.prop('tagName')?.toLowerCase();
      if ((firstTag === 'line' || firstTag === 'path') && group.children().length > 10) {
        group.children().each((__, child) => {
          const childElement = finalSvg(child);
          const childTag: string | undefined = childElement.prop('tagName')?.toLowerCase();

          if (childTag === 'line' || childTag === 'path') {
            if (!isConnectorWithinBounds(toShapeData(childElement), overlay.focusBounds)) {
              childElement.remove();
            }
            return;
          }

          childElement.remove();
        });

        if (group.children().length === 0) {
          group.remove();
        }
      }
    });
  }
}

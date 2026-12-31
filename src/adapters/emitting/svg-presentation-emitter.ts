import { PresentationEmitter } from '../../ports';
import {
  Bounds,
  ChildWrapperStep,
  ChildWrapperTransform,
  DESIGN_VIEWPORT,
  PlanStep,
  PresentationPlan
} from '../../domain';
import { GROUND } from '../theme';
import { escapeXml } from './escape-xml';
import { navigationBarMarkup } from './navigation-bar';
import { presentationCss } from './presentation-stylesheet';
import { takeSharedStyle } from './share-diagram-style';
import { targetClasses } from './target-selector';
import { ParsedSvgDiagrams, DiagramDocument } from '../parsing/mermaid-svg-parser';
import { appendChild, copyChildren, findAll, parseElement, serializeElement, wrapIn } from '../parsing/svg-tree';

const formatWrapperTransform = ({ translate, scale, contentOffset }: ChildWrapperTransform): string =>
  `translate(${translate.x}, ${translate.y}) scale(${scale}) translate(${contentOffset.x}, ${contentOffset.y})`;

const CAMERA_ID = 'camera';

export class SvgPresentationEmitter implements PresentationEmitter<ParsedSvgDiagrams> {
  emit(parsed: ParsedSvgDiagrams, plan: PresentationPlan): string {
    const documentOf = (name: string): DiagramDocument => {
      const document = parsed.documents.get(name);
      if (!document) throw new Error(`Diagram "${name}" was not parsed.`);
      return document;
    };

    const { root } = documentOf(plan.rootName);
    const otherRoots = Array.from(parsed.documents.values(), (document) => document.root).filter(
      (other) => other !== root
    );
    const sharedStyle = takeSharedStyle(root, otherRoots, CAMERA_ID);
    const classesByTarget = new Map(
      plan.cameraRules.map(({ targetId }, index) => [targetId, targetClasses(index, plan.cameraRules.length)])
    );
    for (const step of plan.steps) {
      this.applyStep(step, documentOf, classesByTarget);
    }

    const { width, height } = DESIGN_VIEWPORT;
    const masterSvg = parseElement(
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" id="master-svg" xml:lang="en" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" width="100%" height="100%">` +
        `<title>${escapeXml(plan.title)}</title>` +
        `<style>${escapeXml(presentationCss(plan))}</style>` +
        (sharedStyle === undefined ? '' : `<style>${escapeXml(sharedStyle)}</style>`) +
        `<g id="${CAMERA_ID}"></g>` +
        `${navigationBarMarkup(plan)}</svg>`
    );
    const [camera] = findAll(masterSvg, `#${CAMERA_ID}`);
    appendChild(camera, root);
    return serializeElement(masterSvg);
  }

  private applyStep(
    step: PlanStep,
    documentOf: (name: string) => DiagramDocument,
    classesByTarget: ReadonlyMap<string, readonly string[]>
  ): void {
    if (step.kind === 'anchor') {
      const label = `Open ${escapeXml(step.targetTitle)} diagram`;
      const anchor = parseElement(`<a href="#${step.targetId}"><title>${label}</title></a>`);
      wrapIn(anchor, documentOf(step.diagramName).nodeElements[step.nodeIndex]);
      return;
    }
    const classes = ['child-diagram', ...(classesByTarget.get(step.targetId) ?? [])];
    this.appendChildWrapper(step, documentOf(step.parentName), documentOf(step.childName), classes);
  }

  private appendChildWrapper(
    step: ChildWrapperStep,
    parent: DiagramDocument,
    child: DiagramDocument,
    classes: readonly string[]
  ): void {
    const groundRect = (className: string, { x, y, width, height }: Bounds): string =>
      `<rect class="${className}" x="${x}" y="${y}" width="${width}" height="${height}" fill="${GROUND}"/>`;
    const childWrapper = parseElement(
      `<g id="${step.targetId}" class="${classes.join(' ')}" transform="${formatWrapperTransform(step.transform)}">` +
        groundRect('child-diagram-cover', step.cover) +
        groundRect('child-diagram-backdrop', step.backdrop) +
        `</g>`
    );
    for (const node of copyChildren(child.root)) appendChild(childWrapper, node);
    appendChild(parent.root, childWrapper);
  }
}

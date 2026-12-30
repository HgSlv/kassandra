import * as cheerio from 'cheerio';
import { PresentationEmitter } from '../../application';
import { ChildWrapperStep, ChildWrapperTransform, DESIGN_VIEWPORT, PlanStep, PresentationPlan } from '../../domain';
import { GROUND } from '../theme';
import { escapeXml } from './escape-xml';
import { navigationBarMarkup } from './navigation-bar';
import { presentationCss } from './presentation-stylesheet';
import { CheerioParsedDiagrams, DiagramDocument } from '../parsing/cheerio-svg-parser';

const formatWrapperTransform = ({ translate, scale, contentOffset }: ChildWrapperTransform): string =>
  `translate(${translate.x}, ${translate.y}) scale(${scale}) translate(${contentOffset.x}, ${contentOffset.y})`;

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
    style.text(presentationCss(plan));
    masterSvg.append(style);

    const camera = finalSvg('<g id="camera"></g>');
    camera.append(documentOf(plan.rootName).root);
    masterSvg.append(camera);

    masterSvg.append(finalSvg(navigationBarMarkup(plan)));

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

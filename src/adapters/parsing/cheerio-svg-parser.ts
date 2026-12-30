import * as fs from 'fs-extra';
import * as path from 'path';
import * as cheerio from 'cheerio';
import type { Cheerio, CheerioAPI } from 'cheerio';
import { isTag } from 'domhandler';
import type { AnyNode, Element } from 'domhandler';
import { ParsedDiagrams, SvgParser } from '../../ports';
import {
  composeMatrices,
  assignTargetIds,
  createDiagram,
  Diagram,
  IDENTITY_MATRIX,
  isIdentityMatrix,
  Matrix,
  NodeSnapshot,
  parseTransform,
  parseViewBox,
  ShapeData,
  ViewBox
} from '../../domain';
import { renameDiagramIdPrefix } from './rename-diagram-id-prefix';

export interface DiagramDocument {
  readonly $: CheerioAPI;
  readonly root: Cheerio<Element>;
  readonly nodeElements: readonly Element[];
}

export interface CheerioParsedDiagrams extends ParsedDiagrams {
  readonly documents: ReadonlyMap<string, DiagramDocument>;
}

/** The first match inside a node draws its frame. */
export const FRAME_SHAPE_SELECTOR = '.label-container, .basic, rect, circle, polygon';
const LABEL_SELECTOR = 'text tspan, text, foreignObject';

const CONTENT_SHAPE_TAGS = ['rect', 'circle', 'ellipse', 'polygon'];
/** Their shapes are not drawn where their coordinates say. */
const TEMPLATE_CONTAINER_SELECTOR = 'defs, marker, symbol';

function transformInto(element: Element, ancestor: Element): Matrix {
  let matrix = IDENTITY_MATRIX;
  let current: Element | null = element;
  while (current && current !== ancestor) {
    matrix = composeMatrices(parseTransform(current.attribs.transform), matrix);
    const parent: AnyNode | null = current.parent;
    current = parent && isTag(parent) ? parent : null;
  }
  return matrix;
}

function toShapeData(element: Cheerio<Element>, readIn?: Element): ShapeData {
  const attributes = { ...element.attr() };
  const tagName: string | undefined = element.prop('tagName');
  const shape = { tag: tagName?.toLowerCase(), attributes };
  if (!readIn) return shape;
  const transform = transformInto(element[0], readIn);
  return isIdentityMatrix(transform) ? shape : { ...shape, transform };
}

function firstShape(element: Cheerio<Element>, selector: string, readIn?: Element): ShapeData | null {
  const shape = element.find(selector).first();
  return shape.length > 0 ? toShapeData(shape, readIn) : null;
}

const textsOf = ($: CheerioAPI, elements: Cheerio<Element>): string[] =>
  elements.toArray().map((element) => $(element).text());

const isC4 = (root: Cheerio<Element>): boolean => root.is('[aria-roledescription="c4"]');

/** Mermaid gives C4 boundaries no class of their own. */
const c4Boundaries = ($: CheerioAPI, root: Cheerio<Element>): Cheerio<Element> =>
  root
    .find('g')
    .not('.node, .node *')
    .filter((_, group) => $(group).children('rect').length > 0 && $(group).children('text').length > 0);

/** C4 boxes and boundaries also show a type and a description, which must not link. */
function c4Name($: CheerioAPI, element: Cheerio<Element>): string {
  const boxNameRows = element.find('.c4-name .text-outer-tspan');
  return boxNameRows.length > 0 ? textsOf($, boxNameRows).join(' ') : element.children('text').first().text();
}

/** Nodes come before subgraphs so that a node wins a label they share. */
function findDiagramNodes($: CheerioAPI, root: Cheerio<Element>): Element[] {
  const flowchartNodes = root.find('.node');
  const subgraphs = isC4(root) ? c4Boundaries($, root) : root.find('.cluster');
  if (flowchartNodes.length + subgraphs.length > 0) {
    return [...flowchartNodes.toArray(), ...subgraphs.toArray()];
  }

  const holdsTextAndShape = (group: Element): boolean =>
    $(group).find('text, foreignObject').text().trim().length > 0 &&
    $(group).find('rect, circle, polygon, ellipse').length > 0;
  return root.find('g').toArray().filter(holdsTextAndShape);
}

function snapshotNode($: CheerioAPI, root: Cheerio<Element>, element: Element): NodeSnapshot {
  const node = $(element);
  return {
    labelTexts: isC4(root) ? [c4Name($, node)] : textsOf($, node.find(LABEL_SELECTOR)),
    frameShape: firstShape(node, FRAME_SHAPE_SELECTOR, element),
    foreignObject: firstShape(node, 'foreignObject'),
    nodeToDiagram: transformInto(element, root[0])
  };
}

function contentShapes($: CheerioAPI, root: Cheerio<Element>): ShapeData[] {
  const isTemplate = (shape: Element): boolean => $(shape).closest(TEMPLATE_CONTAINER_SELECTOR).length > 0;
  return CONTENT_SHAPE_TAGS.flatMap((tag) =>
    root
      .find(tag)
      .toArray()
      .filter((shape) => !isTemplate(shape))
      .map((shape) => toShapeData($(shape), root[0]))
  );
}

function prepareForEmbedding($: CheerioAPI, root: Cheerio<Element>, targetId: string, viewBox: ViewBox): void {
  const renderedId = root.attr('id');
  if (renderedId) renameDiagramIdPrefix($, root, renderedId, targetId);
  root.attr('id', targetId);
  root.addClass('diagram-group');
  root.attr('width', viewBox.width.toString());
  root.attr('height', viewBox.height.toString());
  root.removeAttr('style'); // Mermaid sets a max-width there.
}

const diagramNameOf = (svgPath: string): string => path.basename(svgPath, '.svg');

export class CheerioSvgParser implements SvgParser<CheerioParsedDiagrams> {
  async parse(svgPaths: readonly string[]): Promise<CheerioParsedDiagrams> {
    const diagrams: Diagram[] = [];
    const documents = new Map<string, DiagramDocument>();
    const targetIds = assignTargetIds(svgPaths.map(diagramNameOf));

    for (const svgPath of svgPaths) {
      const name = diagramNameOf(svgPath);
      const targetId = targetIds.get(name) ?? '';
      const $ = cheerio.load(await fs.readFile(svgPath, 'utf-8'), { xmlMode: true });
      const root = $('svg').first();
      const viewBox = parseViewBox({
        viewBox: root.attr('viewBox'),
        width: root.attr('width'),
        height: root.attr('height')
      });
      prepareForEmbedding($, root, targetId, viewBox);

      const nodeElements = findDiagramNodes($, root);
      diagrams.push(
        createDiagram({
          name,
          targetId,
          viewBox,
          contentShapes: contentShapes($, root),
          nodes: nodeElements.map((element) => snapshotNode($, root, element))
        })
      );
      documents.set(name, { $, root, nodeElements });
    }

    return { diagrams, documents };
  }
}

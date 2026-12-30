import * as fs from 'fs-extra';
import * as path from 'path';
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
import { Element, findAll, findFirst, parseElement, textContent } from './svg-tree';

export interface DiagramDocument {
  readonly root: Element;
  readonly nodeElements: readonly Element[];
}

export interface ParsedSvgDiagrams extends ParsedDiagrams {
  readonly documents: ReadonlyMap<string, DiagramDocument>;
}

/** The first match inside a node draws its frame. */
export const FRAME_SHAPE_SELECTOR = '.label-container, .basic, rect, circle, polygon';
const LABEL_SELECTOR = 'text tspan, text, foreignObject';

/** The shapes in a template are not drawn where their coordinates say. */
const CONTENT_SHAPE_SELECTOR = ':is(rect, circle, ellipse, polygon):not(defs *, marker *, symbol *)';

function transformInto(element: Element, ancestor: Element): Matrix {
  let matrix = IDENTITY_MATRIX;
  let current: Element | null = element;
  while (current && current !== ancestor) {
    matrix = composeMatrices(parseTransform(current.attribs.transform), matrix);
    current = current.parentNode instanceof Element ? current.parentNode : null;
  }
  return matrix;
}

function toShapeData(element: Element, relativeTo?: Element): ShapeData {
  const shape = { tag: element.name.toLowerCase(), attributes: { ...element.attribs } };
  if (!relativeTo) return shape;
  const transform = transformInto(element, relativeTo);
  return isIdentityMatrix(transform) ? shape : { ...shape, transform };
}

function firstShape(element: Element, selector: string, relativeTo?: Element): ShapeData | null {
  const shape = findFirst(element, selector);
  return shape ? toShapeData(shape, relativeTo) : null;
}

const isC4 = (root: Element): boolean => root.attribs['aria-roledescription'] === 'c4';

/** Mermaid gives C4 boundaries no class of their own. */
const C4_BOUNDARY_SELECTOR = 'g:has(> rect):has(> text):not(.node, .node *)';

/** C4 boxes and boundaries also show a type and a description, which must not link. */
function c4Name(element: Element): string {
  const boxNameRows = findAll(element, '.c4-name .text-outer-tspan');
  if (boxNameRows.length > 0) return boxNameRows.map(textContent).join(' ');
  const boundaryName = findFirst(element, '> text');
  return boundaryName ? textContent(boundaryName) : '';
}

/** Boxes come before the groups around them so that a box wins a label they share. */
function findDiagramNodes(root: Element): Element[] {
  const boxes = findAll(root, '.node');
  const groups = findAll(root, isC4(root) ? C4_BOUNDARY_SELECTOR : '.cluster');
  if (boxes.length + groups.length > 0) return [...boxes, ...groups];

  const holdsTextAndShape = (group: Element): boolean =>
    findAll(group, 'text, foreignObject').some((text) => textContent(text).trim().length > 0) &&
    findAll(group, 'rect, circle, polygon, ellipse').length > 0;
  return findAll(root, 'g').filter(holdsTextAndShape);
}

function snapshotNode(root: Element, element: Element): NodeSnapshot {
  return {
    labelTexts: isC4(root) ? [c4Name(element)] : findAll(element, LABEL_SELECTOR).map(textContent),
    frameShape: firstShape(element, FRAME_SHAPE_SELECTOR, element),
    foreignObject: firstShape(element, 'foreignObject'),
    nodeToDiagram: transformInto(element, root)
  };
}

const contentShapes = (root: Element): ShapeData[] =>
  findAll(root, CONTENT_SHAPE_SELECTOR).map((shape) => toShapeData(shape, root));

function prepareForEmbedding(root: Element, targetId: string, viewBox: ViewBox): void {
  const { attribs } = root;
  if (attribs.id) renameDiagramIdPrefix(root, attribs.id, targetId);
  attribs.id = targetId;
  attribs.class = attribs.class ? `${attribs.class} diagram-group` : 'diagram-group';
  attribs.width = viewBox.width.toString();
  attribs.height = viewBox.height.toString();
  delete attribs.style; // Mermaid sets a max-width there.
}

const diagramNameOf = (svgPath: string): string => path.basename(svgPath, '.svg');

export class MermaidSvgParser implements SvgParser<ParsedSvgDiagrams> {
  async parse(svgPaths: readonly string[]): Promise<ParsedSvgDiagrams> {
    const diagrams: Diagram[] = [];
    const documents = new Map<string, DiagramDocument>();
    const targetIds = assignTargetIds(svgPaths.map(diagramNameOf));

    for (const svgPath of svgPaths) {
      const name = diagramNameOf(svgPath);
      const targetId = targetIds.get(name) ?? '';
      const root = parseElement(await fs.readFile(svgPath, 'utf-8'));
      const viewBox = parseViewBox({
        viewBox: root.attribs.viewBox,
        width: root.attribs.width,
        height: root.attribs.height
      });
      prepareForEmbedding(root, targetId, viewBox);

      const nodeElements = findDiagramNodes(root);
      diagrams.push(
        createDiagram({
          name,
          targetId,
          viewBox,
          contentShapes: contentShapes(root),
          nodes: nodeElements.map((element) => snapshotNode(root, element))
        })
      );
      documents.set(name, { root, nodeElements });
    }

    return { diagrams, documents };
  }
}

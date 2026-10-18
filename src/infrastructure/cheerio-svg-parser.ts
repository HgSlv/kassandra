import * as fs from 'fs-extra';
import * as path from 'path';
import * as cheerio from 'cheerio';
import type { Cheerio, CheerioAPI } from 'cheerio';
import { isTag } from 'domhandler';
import type { AnyNode, Element } from 'domhandler';
import { ParsedDiagrams, SvgParser } from '../application';
import {
  composeMatrices,
  createDiagram,
  Diagram,
  GroupSnapshot,
  IDENTITY_MATRIX,
  isIdentityMatrix,
  Matrix,
  NodeSnapshot,
  parseTransform,
  parseViewBox,
  ShapeData,
  toDiagramTargetId
} from '../domain';
import { renameDiagramIdPrefix } from './svg-id-rename';

/** A parsed diagram document: its cheerio root, `<svg>` element and node elements by index. */
export interface DiagramDocument {
  readonly $: CheerioAPI;
  readonly root: Cheerio<Element>;
  readonly nodeElements: readonly Element[];
}

export interface CheerioParsedDiagrams extends ParsedDiagrams {
  readonly documents: ReadonlyMap<string, DiagramDocument>;
}

const MAIN_SHAPE_SELECTOR = '.label-container, .basic, rect, circle, polygon, ellipse';
const FRAME_SHAPE_SELECTOR = '.label-container, .basic, rect, circle, polygon';
const LABEL_SELECTOR = 'text tspan, text, foreignObject';

const CONTENT_SHAPE_TAGS = ['rect', 'circle', 'ellipse', 'polygon'];
/** Containers whose shapes are templates, not drawn where their coordinates say. */
const TEMPLATE_CONTAINER_SELECTOR = 'defs, marker, symbol';

/**
 * Maps `element`'s own coordinates into those of its ancestor `container`: the `transform`
 * attributes of `element` and of every ancestor below `container`, composed.
 */
function transformInto(element: Element, container: Element): Matrix {
  let matrix = IDENTITY_MATRIX;
  let current: Element | null = element;
  while (current && current !== container) {
    matrix = composeMatrices(parseTransform(current.attribs.transform), matrix);
    const parent: AnyNode | null = current.parent;
    current = parent && isTag(parent) ? parent : null;
  }
  return matrix;
}

/** The shape's tag and attributes; with `container`, also how its coordinates map into that container's. */
export function toShapeData(element: Cheerio<Element>, container?: Element): ShapeData {
  const attributes: Record<string, string> = {};
  const raw = element.attr();
  if (raw) Object.assign(attributes, raw);
  const tagName: string | undefined = element.prop('tagName');
  const shape = { tag: tagName?.toLowerCase(), attributes };
  if (!container) return shape;
  const transform = transformInto(element[0], container);
  return isIdentityMatrix(transform) ? shape : { ...shape, transform };
}

function firstShape(element: Cheerio<Element>, selector: string, container?: Element): ShapeData | null {
  const shape = element.find(selector).first();
  return shape.length > 0 ? toShapeData(shape, container) : null;
}

function labelTexts($: CheerioAPI, element: Cheerio<Element>): string[] {
  const texts: string[] = element
    .find(LABEL_SELECTOR)
    .map((_, el) => $(el).text())
    .get();
  return texts;
}

/** Flowchart `.node` elements, else groups that hold both text and a shape. */
function findDiagramNodes($: CheerioAPI, root: Cheerio<Element>): Element[] {
  const flowchartNodes = root.find('.node');
  if (flowchartNodes.length > 0) {
    return flowchartNodes.toArray();
  }

  return root
    .find('g')
    .filter((_, el) => {
      const candidate = $(el);
      const text = candidate.find('text, foreignObject').text().trim();
      if (!text) return false;
      return candidate.find('rect, circle, polygon, ellipse').length > 0;
    })
    .toArray();
}

function snapshotNode($: CheerioAPI, root: Cheerio<Element>, element: Element): NodeSnapshot {
  const node = $(element);
  return {
    labelTexts: labelTexts($, node),
    frameShape: firstShape(node, FRAME_SHAPE_SELECTOR, element),
    foreignObject: firstShape(node, 'foreignObject'),
    transform: transformInto(element, root[0])
  };
}

function snapshotGroups($: CheerioAPI, root: Cheerio<Element>): GroupSnapshot[] {
  const groups: GroupSnapshot[] = [];
  root.find('g').each((_, el) => {
    const group = $(el);
    const shape = firstShape(group, MAIN_SHAPE_SELECTOR, root[0]);
    if (shape) groups.push({ shape, labelTexts: labelTexts($, group) });
  });
  return groups;
}

function contentShapes($: CheerioAPI, root: Cheerio<Element>): ShapeData[] {
  return CONTENT_SHAPE_TAGS.flatMap((tag) =>
    root
      .find(tag)
      .toArray()
      .filter((el) => $(el).closest(TEMPLATE_CONTAINER_SELECTOR).length === 0)
      .map((el) => toShapeData($(el), root[0]))
  );
}

/** Loads rendered diagram SVGs, prepares their `<svg>` roots for embedding and extracts domain data. */
export class CheerioSvgParser implements SvgParser<CheerioParsedDiagrams> {
  async parse(svgPaths: readonly string[]): Promise<CheerioParsedDiagrams> {
    const diagrams: Diagram[] = [];
    const documents = new Map<string, DiagramDocument>();

    for (const svgPath of svgPaths) {
      const name = path.basename(svgPath, '.svg');
      const content = await fs.readFile(svgPath, 'utf-8');
      const $ = cheerio.load(content, { xmlMode: true });

      const root = $('svg').first();
      const viewBox = parseViewBox({
        viewBox: root.attr('viewBox'),
        width: root.attr('width'),
        height: root.attr('height')
      });

      // The original <svg> element is kept so its viewBox semantics are preserved.
      const targetId = toDiagramTargetId(name);
      const renderedId = root.attr('id');
      if (renderedId) renameDiagramIdPrefix($, root, renderedId, targetId);
      root.attr('id', targetId);
      root.addClass('diagram-group');
      root.attr('width', viewBox.width.toString());
      root.attr('height', viewBox.height.toString());
      root.removeAttr('style'); // mermaid adds a max-width style

      const nodeElements = findDiagramNodes($, root);
      diagrams.push(
        createDiagram({
          name,
          viewBox,
          contentShapes: contentShapes($, root),
          nodes: nodeElements.map((element) => snapshotNode($, root, element)),
          groups: snapshotGroups($, root)
        })
      );
      documents.set(name, { $, root, nodeElements });
    }

    return { diagrams, documents };
  }
}

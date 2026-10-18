import * as fs from 'fs-extra';
import * as path from 'path';
import * as cheerio from 'cheerio';
import { ParsedDiagrams, SvgParser } from '../application';
import {
  createDiagram,
  Diagram,
  GroupSnapshot,
  NodeSnapshot,
  parseViewBox,
  ShapeData,
  toDiagramTargetId
} from '../domain';

/** A parsed diagram document: its cheerio root, `<svg>` element and node elements by index. */
export interface DiagramDocument {
  readonly $: cheerio.Root;
  readonly root: cheerio.Cheerio;
  readonly nodeElements: readonly cheerio.Element[];
}

export interface CheerioParsedDiagrams extends ParsedDiagrams {
  readonly documents: ReadonlyMap<string, DiagramDocument>;
}

const MAIN_SHAPE_SELECTOR = '.label-container, .basic, rect, circle, polygon, ellipse';
const FRAME_SHAPE_SELECTOR = '.label-container, .basic, rect, circle, polygon';
const LABEL_SELECTOR = 'text tspan, text, foreignObject';

export function toShapeData(element: cheerio.Cheerio): ShapeData {
  const attributes: Record<string, string> = {};
  const raw = element.attr();
  if (raw) Object.assign(attributes, raw);
  const tagName: string | undefined = element.prop('tagName');
  return { tag: tagName?.toLowerCase(), attributes };
}

function firstShape(element: cheerio.Cheerio, selector: string): ShapeData | null {
  const shape = element.find(selector).first();
  return shape.length > 0 ? toShapeData(shape) : null;
}

function labelTexts($: cheerio.Root, element: cheerio.Cheerio): string[] {
  const texts: string[] = element
    .find(LABEL_SELECTOR)
    .map((_, el) => $(el).text())
    .get();
  return texts;
}

/** Flowchart `.node` elements, else groups that hold both text and a shape. */
function findDiagramNodes($: cheerio.Root, root: cheerio.Cheerio): cheerio.Element[] {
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

function snapshotNode($: cheerio.Root, element: cheerio.Element): NodeSnapshot {
  const node = $(element);
  return {
    labelTexts: labelTexts($, node),
    areaShape: firstShape(node, MAIN_SHAPE_SELECTOR),
    frameShape: firstShape(node, FRAME_SHAPE_SELECTOR),
    foreignObject: firstShape(node, 'foreignObject'),
    transform: node.attr('transform')
  };
}

function snapshotGroups($: cheerio.Root, root: cheerio.Cheerio): GroupSnapshot[] {
  const groups: GroupSnapshot[] = [];
  root.find('g').each((_, el) => {
    const group = $(el);
    const shape = firstShape(group, MAIN_SHAPE_SELECTOR);
    if (shape) groups.push({ shape, labelTexts: labelTexts($, group) });
  });
  return groups;
}

function contentShapes($: cheerio.Root, root: cheerio.Cheerio): ShapeData[] {
  return ['rect', 'circle', 'ellipse'].flatMap((tag) =>
    root
      .find(tag)
      .toArray()
      .map((el) => toShapeData($(el)))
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
      root.attr('id', toDiagramTargetId(name));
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
          nodes: nodeElements.map((element) => snapshotNode($, element)),
          groups: snapshotGroups($, root)
        })
      );
      documents.set(name, { $, root, nodeElements });
    }

    return { diagrams, documents };
  }
}

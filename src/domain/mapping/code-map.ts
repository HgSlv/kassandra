import { escapeQuotedLabel } from '../linking/escape-label';
import { ManifestLink } from '../linking/link-manifest';
import { normalizeName } from '../linking/link-resolver';
import { CodeGraph } from './code-graph';
import { drawCode } from './draw-code';
import { Drawing } from './drawing';

export interface MapDiagram {
  readonly name: string;
  readonly title: string;
  readonly mermaidSource: string;
}

/** One diagram per folder, group, and file or class that opens; a box that opens links to its diagram. */
export interface CodeMap {
  readonly rootName: string;
  readonly diagrams: readonly MapDiagram[];
  readonly links: readonly ManifestLink[];
}

/** Names become file names and URL fragments. */
const MAX_NAME_LENGTH = 80;

const listDrawings = (drawing: Drawing): Drawing[] => [
  drawing,
  ...drawing.boxes.flatMap(({ opens }) => (opens ? listDrawings(opens) : []))
];

/** Names must differ in the way links are matched, and from every box that opens nothing, or it would link to one. */
function nameDrawings(drawings: readonly Drawing[]): Map<Drawing, string> {
  const closedBoxes = drawings.flatMap(({ boxes }) => boxes.filter(({ opens }) => !opens));
  const taken = new Set(closedBoxes.map(({ label }) => normalizeName(label)));
  const nameByDrawing = new Map<Drawing, string>();
  for (const drawing of drawings) {
    const baseName = drawing.title.replace(/[^\p{L}\p{N}._-]+/gu, '-').slice(0, MAX_NAME_LENGTH);
    let name = baseName;
    for (let suffix = 2; taken.has(normalizeName(name)); suffix += 1) name = `${baseName}-${suffix}`;
    taken.add(normalizeName(name));
    nameByDrawing.set(drawing, name);
  }
  return nameByDrawing;
}

function toMermaid({ boxes, arrows }: Drawing): string {
  const idOf = new Map(boxes.map((box, index) => [box, `n${index}`]));
  const nodes = boxes.map((box) => `  ${idOf.get(box)}["${escapeQuotedLabel(box.label)}"]`);
  const edges = arrows.map(({ from, to }) => `  ${idOf.get(from)} --> ${idOf.get(to)}`).sort();
  return ['flowchart TD', ...nodes, ...edges, ''].join('\n');
}

export function mapCode(graph: CodeGraph, title: string): CodeMap {
  const root = drawCode(graph, title);
  const nameByDrawing = nameDrawings(listDrawings(root));
  const linksFrom = ({ boxes }: Drawing, name: string): ManifestLink[] =>
    boxes.flatMap(({ label, opens }) => {
      const target = opens && nameByDrawing.get(opens);
      return target === undefined ? [] : [{ diagram: name, node: label, target }];
    });
  return {
    rootName: nameByDrawing.get(root) ?? title,
    diagrams: [...nameByDrawing].map(([drawing, name]) => ({
      name,
      title: drawing.title,
      mermaidSource: toMermaid(drawing)
    })),
    links: [...nameByDrawing].flatMap(([drawing, name]) => linksFrom(drawing, name))
  };
}

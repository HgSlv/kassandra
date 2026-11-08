import fs from 'node:fs';
import path from 'node:path';
import { DiagramEntry, DiagramRenderer, RenderResult } from '../src/application';

const ENTITIES: Record<string, string> = {
  '#35;': '#',
  '#quot;': '"',
  '#amp;': '&',
  '#lt;': '<',
  '#gt;': '>',
  '#96;': '`'
};
const xmlEscape = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A box with a label, the shape a diagram node gives the parser: a group holding a rect and text. */
export const labelledBox = (label: string, x: number, y: number): string =>
  `<g><rect x="${x}" y="${y}" width="150" height="65"/><text x="${x + 75}" y="${y + 32}"><tspan>${xmlEscape(label)}</tspan></text></g>`;

/** What mermaid would draw for a generated overview: one box per `dN["label"]` line, in a row. */
export function overviewSvg(definition: string): string {
  const labels = Array.from(definition.matchAll(/^ {2}d\d+\["(.*)"\]$/gm), (match) =>
    match[1].replace(/#\w+;/g, (entity) => ENTITIES[entity] ?? entity)
  );
  const boxes = labels.map((label, index) => labelledBox(label, index * 200, 0)).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${labels.length * 200} 100">${boxes}</svg>`;
}

/**
 * Stands in for mermaid-cli: file entries return the hand-written render of that name from
 * `renderedDir`; inline entries get an overview SVG written there. Entries named in `failing` fail.
 */
export class HandWrittenRenders implements DiagramRenderer {
  readonly rendered: DiagramEntry[][] = [];

  constructor(
    private readonly renderedDir: string,
    private readonly failing: Record<string, string> = {}
  ) {}

  render(entries: readonly DiagramEntry[]): Promise<RenderResult> {
    this.rendered.push([...entries]);
    const svgPaths: string[] = [];
    const failures: RenderResult['failures'] = [];
    for (const entry of entries) {
      if (entry.name in this.failing) {
        failures.push({ name: entry.name, message: this.failing[entry.name] });
        continue;
      }
      const svgPath = path.join(this.renderedDir, `${entry.name}.svg`);
      if (entry.definition !== undefined) fs.writeFileSync(svgPath, overviewSvg(entry.definition));
      svgPaths.push(svgPath);
    }
    return Promise.resolve({ svgPaths, failures });
  }
}

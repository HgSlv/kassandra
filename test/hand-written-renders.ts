import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DiagramEntry, DiagramRenderer, RenderResult } from '../src/ports';
import { escapeXml } from '../src/adapters/emitting/escape-xml';
import { RecordedBuild, recordBuild } from './record-build';

const ENTITIES: Record<string, string> = {
  '#35;': '#',
  '#quot;': '"',
  '#amp;': '&',
  '#lt;': '<',
  '#gt;': '>',
  '#96;': '`'
};
/** The parser takes a group holding a rect and text for a node. */
export const labelledBox = (label: string, x: number, y: number): string =>
  `<g><rect x="${x}" y="${y}" width="150" height="65"/><text x="${x + 75}" y="${y + 32}"><tspan>${escapeXml(label)}</tspan></text></g>`;

export const svgOf = (width: number, height: number, body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${body}</svg>`;

function overviewSvg(mermaidSource: string): string {
  const labels = Array.from(mermaidSource.matchAll(/^ {2}d\d+\["(.*)"\]$/gm), (match) =>
    match[1].replace(/#\w+;/g, (entity) => ENTITIES[entity] ?? entity)
  );
  const boxes = labels.map((label, index) => labelledBox(label, index * 200, 0)).join('');
  return svgOf(labels.length * 200, 100, boxes);
}

/** Stands in for mermaid-cli; a generated entry gets an overview SVG drawn from its source. */
class HandWrittenRenders implements DiagramRenderer {
  readonly rendered: DiagramEntry[][] = [];

  constructor(
    private readonly renderedDir: string,
    private readonly failing: Record<string, string> = {},
    private readonly alterOverview: (svg: string) => string = (svg) => svg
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
      if (entry.mermaidSource !== undefined)
        fs.writeFileSync(svgPath, this.alterOverview(overviewSvg(entry.mermaidSource)));
      svgPaths.push(svgPath);
    }
    return Promise.resolve({ svgPaths, failures });
  }
}

export interface HandWrittenBuildOptions {
  readonly rootName?: string;
  readonly manifest?: object;
  readonly titleByName?: Record<string, string>;
  /** Error message by the name of each diagram that fails to render. */
  readonly failing?: Record<string, string>;
  readonly alterOverview?: (svg: string) => string;
}

/** The root is `main` unless named; `rendered` lists the entries of each render call. */
export async function buildFromRenders(
  svgByName: Record<string, string>,
  { rootName = 'main', manifest, titleByName, failing, alterOverview }: HandWrittenBuildOptions = {}
): Promise<RecordedBuild & { rendered: DiagramEntry[][] }> {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kassandra-renders-'));
  try {
    const inputDir = path.join(workDir, 'diagrams');
    const renderedDir = path.join(workDir, 'rendered');
    fs.mkdirSync(inputDir);
    fs.mkdirSync(renderedDir);
    for (const [name, svg] of Object.entries(svgByName)) {
      fs.writeFileSync(path.join(inputDir, `${name}.mmd`), 'graph TD\n');
      fs.writeFileSync(path.join(renderedDir, `${name}.svg`), svg);
    }
    if (manifest) fs.writeFileSync(path.join(inputDir, 'kassandra.json'), JSON.stringify(manifest));

    const renderer = new HandWrittenRenders(renderedDir, failing, alterOverview);
    return { ...(await recordBuild(inputDir, rootName, renderer, titleByName)), rendered: renderer.rendered };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

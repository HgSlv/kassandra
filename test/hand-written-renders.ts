import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DiagramEntry, DiagramRenderer, RenderResult } from '../src/application';
import { escapeXml } from '../src/infrastructure/emitting/escape-xml';
import { RecordedBuild, recordBuild } from './record-build';

const ENTITIES: Record<string, string> = {
  '#35;': '#',
  '#quot;': '"',
  '#amp;': '&',
  '#lt;': '<',
  '#gt;': '>',
  '#96;': '`'
};
/** A box with a label, the shape a node or a sequence-diagram participant gives the parser: a group holding a rect and text. */
export const labelledBox = (label: string, x: number, y: number): string =>
  `<g><rect x="${x}" y="${y}" width="150" height="65"/><text x="${x + 75}" y="${y + 32}"><tspan>${escapeXml(label)}</tspan></text></g>`;

/** A diagram render drawn from (0, 0) to (`width`, `height`). */
export const svgOf = (width: number, height: number, body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${body}</svg>`;

/** What mermaid would draw for a generated overview: one box per `dN["label"]` line, in a row. */
function overviewSvg(definition: string): string {
  const labels = Array.from(definition.matchAll(/^ {2}d\d+\["(.*)"\]$/gm), (match) =>
    match[1].replace(/#\w+;/g, (entity) => ENTITIES[entity] ?? entity)
  );
  const boxes = labels.map((label, index) => labelledBox(label, index * 200, 0)).join('');
  return svgOf(labels.length * 200, 100, boxes);
}

/**
 * Stands in for mermaid-cli: file entries return the hand-written render of that name from
 * `renderedDir`; inline entries get an overview SVG written there. Entries named in `failing` fail.
 */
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
      if (entry.definition !== undefined) fs.writeFileSync(svgPath, this.alterOverview(overviewSvg(entry.definition)));
      svgPaths.push(svgPath);
    }
    return Promise.resolve({ svgPaths, failures });
  }
}

export interface HandWrittenBuildOptions {
  readonly manifest?: object;
  /** Error message by the name of each diagram that fails to render. */
  readonly failing?: Record<string, string>;
  readonly alterOverview?: (svg: string) => string;
}

/** Builds hand-written renders (SVG by diagram name) rooted at `main`, with the entries of each render call. */
export async function buildFromRenders(
  renders: Record<string, string>,
  { manifest, failing, alterOverview }: HandWrittenBuildOptions = {}
): Promise<RecordedBuild & { rendered: DiagramEntry[][] }> {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kassandra-renders-'));
  try {
    const inputDir = path.join(workDir, 'diagrams');
    const renderedDir = path.join(workDir, 'rendered');
    fs.mkdirSync(inputDir);
    fs.mkdirSync(renderedDir);
    for (const [name, svg] of Object.entries(renders)) {
      fs.writeFileSync(path.join(inputDir, `${name}.mmd`), 'graph TD\n');
      fs.writeFileSync(path.join(renderedDir, `${name}.svg`), svg);
    }
    if (manifest) fs.writeFileSync(path.join(inputDir, 'kassandra.json'), JSON.stringify(manifest));

    const renderer = new HandWrittenRenders(renderedDir, failing, alterOverview);
    return { ...(await recordBuild(inputDir, 'main', renderer)), rendered: renderer.rendered };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

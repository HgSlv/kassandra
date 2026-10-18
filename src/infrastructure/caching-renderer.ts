import { createHash } from 'crypto';
import * as path from 'path';
import * as fs from 'fs-extra';
import { DiagramEntry, DiagramRenderer } from '../application';

export interface RenderStats {
  readonly rendered: number;
  readonly cached: number;
}

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

/**
 * Renders only diagrams whose source text changed since an earlier call, reusing the SVG of the rest.
 * Every entry's SVG is written to `outputDir/<name>.svg`, returned in the order given.
 */
export class CachingRenderer implements DiagramRenderer {
  private readonly svgBySourceHash = new Map<string, string>();
  private stats: RenderStats = { rendered: 0, cached: 0 };

  constructor(
    private readonly inner: DiagramRenderer,
    private readonly outputDir: string
  ) {}

  get lastRenderStats(): RenderStats {
    return this.stats;
  }

  async render(entries: readonly DiagramEntry[]): Promise<string[]> {
    const hashes = await Promise.all(entries.map(async (entry) => sha256(await fs.readFile(entry.path, 'utf-8'))));
    const staleEntries = entries.filter((_entry, index) => !this.svgBySourceHash.has(hashes[index]));

    if (staleEntries.length > 0) {
      const renderedPaths = await this.inner.render(staleEntries);
      for (const [index, renderedPath] of renderedPaths.entries()) {
        const entryIndex = entries.indexOf(staleEntries[index]);
        this.svgBySourceHash.set(hashes[entryIndex], await fs.readFile(renderedPath, 'utf-8'));
      }
    }

    await fs.ensureDir(this.outputDir);
    const outputPaths: string[] = [];
    for (const [index, entry] of entries.entries()) {
      const svg = this.svgBySourceHash.get(hashes[index]);
      if (svg === undefined) {
        throw new Error(`Renderer returned no SVG for diagram "${entry.name}"`);
      }
      const outputPath = path.join(this.outputDir, `${entry.name}.svg`);
      await fs.writeFile(outputPath, svg);
      outputPaths.push(outputPath);
    }

    this.stats = { rendered: staleEntries.length, cached: entries.length - staleEntries.length };
    return outputPaths;
  }
}

import { createHash } from 'crypto';
import * as path from 'path';
import * as fs from 'fs-extra';
import { DiagramEntry, DiagramRenderer, RenderResult } from '../application';
import { readDefinition } from './read-definition';

export interface RenderStats {
  readonly rendered: number;
  readonly cached: number;
}

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

/**
 * Renders only diagrams whose source text changed since an earlier call, reusing the SVG of the rest.
 * Every rendered entry's SVG is written to `outputDir/<name>.svg`, returned in the order given.
 * Entries the inner renderer fails on are reported as failures and cached nothing, so they are retried.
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

  async render(entries: readonly DiagramEntry[]): Promise<RenderResult> {
    const hashByName = new Map(
      await Promise.all(
        entries.map(async (entry): Promise<[string, string]> => [entry.name, sha256(await readDefinition(entry))])
      )
    );
    const staleEntries = entries.filter((entry) => !this.svgBySourceHash.has(hashByName.get(entry.name) ?? ''));

    let failures: RenderResult['failures'] = [];
    if (staleEntries.length > 0) {
      const renderResult = await this.inner.render(staleEntries);
      failures = renderResult.failures;
      for (const renderedPath of renderResult.svgPaths) {
        const hash = hashByName.get(path.basename(renderedPath, '.svg'));
        if (hash !== undefined) this.svgBySourceHash.set(hash, await fs.readFile(renderedPath, 'utf-8'));
      }
    }

    await fs.ensureDir(this.outputDir);
    const failedNames = new Set(failures.map((failure) => failure.name));
    const svgPaths: string[] = [];
    for (const entry of entries) {
      if (failedNames.has(entry.name)) continue;
      const svg = this.svgBySourceHash.get(hashByName.get(entry.name) ?? '');
      if (svg === undefined) {
        throw new Error(`Renderer returned no SVG for diagram "${entry.name}"`);
      }
      const outputPath = path.join(this.outputDir, `${entry.name}.svg`);
      await fs.writeFile(outputPath, svg);
      svgPaths.push(outputPath);
    }

    this.stats = { rendered: staleEntries.length - failures.length, cached: entries.length - staleEntries.length };
    return { svgPaths, failures };
  }
}

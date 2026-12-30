import { createHash } from 'crypto';
import * as path from 'path';
import * as fs from 'fs-extra';
import { DiagramEntry, DiagramRenderer, RenderResult } from '../../application';
import { readMermaidSource } from './read-mermaid-source';

export interface RenderStats {
  readonly rendered: number;
  readonly cached: number;
}

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

/** Failures are not cached, so a diagram that failed is retried on the next call. */
export class CachingRenderer implements DiagramRenderer {
  private readonly svgBySourceHash = new Map<string, string>();
  private stats: RenderStats = { rendered: 0, cached: 0 };

  constructor(
    private readonly inner: DiagramRenderer,
    private readonly outputDir: string
  ) {}

  /** Counts since the last call, which starts them over. */
  takeStats(): RenderStats {
    const taken = this.stats;
    this.stats = { rendered: 0, cached: 0 };
    return taken;
  }

  async render(entries: readonly DiagramEntry[]): Promise<RenderResult> {
    const hashedEntries = await Promise.all(
      entries.map(async (entry) => ({ entry, sourceHash: sha256(await readMermaidSource(entry)) }))
    );
    const stale = hashedEntries.filter(({ sourceHash }) => !this.svgBySourceHash.has(sourceHash));

    let failures: RenderResult['failures'] = [];
    if (stale.length > 0) {
      const renderResult = await this.inner.render(stale.map(({ entry }) => entry));
      failures = renderResult.failures;
      const hashByName = new Map(hashedEntries.map(({ entry, sourceHash }) => [entry.name, sourceHash]));
      for (const renderedPath of renderResult.svgPaths) {
        const sourceHash = hashByName.get(path.basename(renderedPath, '.svg'));
        if (sourceHash !== undefined) this.svgBySourceHash.set(sourceHash, await fs.readFile(renderedPath, 'utf-8'));
      }
    }

    await fs.ensureDir(this.outputDir);
    const failedNames = new Set(failures.map((failure) => failure.name));
    const svgPaths: string[] = [];
    for (const { entry, sourceHash } of hashedEntries) {
      if (failedNames.has(entry.name)) continue;
      const svg = this.svgBySourceHash.get(sourceHash);
      if (svg === undefined) {
        throw new Error(`Renderer returned no SVG for diagram "${entry.name}"`);
      }
      const outputPath = path.join(this.outputDir, `${entry.name}.svg`);
      await fs.writeFile(outputPath, svg);
      svgPaths.push(outputPath);
    }

    this.stats = {
      rendered: this.stats.rendered + stale.length - failures.length,
      cached: this.stats.cached + entries.length - stale.length
    };
    return { svgPaths, failures };
  }
}

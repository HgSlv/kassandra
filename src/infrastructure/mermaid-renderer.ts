import * as path from 'path';
import * as fs from 'fs-extra';
import type { LaunchOptions } from 'puppeteer';
import { DiagramEntry, DiagramRenderer } from '../application';

export interface MermaidRendererOptions {
  /** Puppeteer launch options, merged over mermaid-cli's own default of `headless: 'shell'`. */
  readonly puppeteerConfig?: LaunchOptions;
}

/** Renders every diagram with mermaid-cli in one shared headless browser into `outputDir/<name>.svg`. */
export class MermaidRenderer implements DiagramRenderer {
  constructor(
    private readonly outputDir: string,
    private readonly options: MermaidRendererOptions = {}
  ) {}

  async render(entries: readonly DiagramEntry[]): Promise<string[]> {
    await fs.ensureDir(this.outputDir);
    // mermaid-cli is ESM-only; with module Node16 tsc emits a real import() here, not a require().
    const { renderMermaid } = await import('@mermaid-js/mermaid-cli');
    const { default: puppeteer } = await import('puppeteer');

    const browser = await puppeteer.launch({ headless: 'shell', ...this.options.puppeteerConfig });
    try {
      const generatedSvgs: string[] = [];
      for (const entry of entries) {
        const definition = await fs.readFile(entry.path, 'utf-8');
        const { data } = await renderMermaid(browser, definition, 'svg', { backgroundColor: 'transparent' });
        const outputPath = path.join(this.outputDir, `${entry.name}.svg`);
        await fs.writeFile(outputPath, Buffer.from(data));
        generatedSvgs.push(outputPath);
      }
      return generatedSvgs;
    } finally {
      await browser.close();
    }
  }
}

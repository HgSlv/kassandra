import * as path from 'path';
import * as fs from 'fs-extra';
import type { Browser, LaunchOptions } from 'puppeteer';
import { DiagramEntry, DiagramRenderer } from '../application';
import { MERMAID_CONFIG } from './diagram-palette';

export interface MermaidRendererOptions {
  /** Puppeteer launch options, merged over mermaid-cli's own default of `headless: 'shell'`. */
  readonly puppeteerConfig?: LaunchOptions;
}

/** One open headless browser that renders diagrams with mermaid-cli into `outputDir/<name>.svg` until closed. */
export class MermaidSession implements DiagramRenderer {
  private constructor(
    private readonly browser: Browser,
    private readonly outputDir: string
  ) {}

  static async open(outputDir: string, options: MermaidRendererOptions = {}): Promise<MermaidSession> {
    const { default: puppeteer } = await import('puppeteer');
    const browser = await puppeteer.launch({ headless: 'shell', ...options.puppeteerConfig });
    return new MermaidSession(browser, outputDir);
  }

  async render(entries: readonly DiagramEntry[]): Promise<string[]> {
    await fs.ensureDir(this.outputDir);
    // mermaid-cli is ESM-only; with module Node16 tsc emits a real import() here, not a require().
    const { renderMermaid } = await import('@mermaid-js/mermaid-cli');

    const generatedSvgs: string[] = [];
    for (const entry of entries) {
      const definition = await fs.readFile(entry.path, 'utf-8');
      const { data } = await renderMermaid(this.browser, definition, 'svg', {
        backgroundColor: 'transparent',
        mermaidConfig: MERMAID_CONFIG
      });
      const outputPath = path.join(this.outputDir, `${entry.name}.svg`);
      await fs.writeFile(outputPath, Buffer.from(data));
      generatedSvgs.push(outputPath);
    }
    return generatedSvgs;
  }

  async close(): Promise<void> {
    await this.browser.close();
  }
}

/** Renders every diagram in one browser launched for the call and closed afterwards. */
export class MermaidRenderer implements DiagramRenderer {
  constructor(
    private readonly outputDir: string,
    private readonly options: MermaidRendererOptions = {}
  ) {}

  async render(entries: readonly DiagramEntry[]): Promise<string[]> {
    const session = await MermaidSession.open(this.outputDir, this.options);
    try {
      return await session.render(entries);
    } finally {
      await session.close();
    }
  }
}

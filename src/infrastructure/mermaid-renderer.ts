import * as path from 'path';
import * as fs from 'fs-extra';
import type { Browser, LaunchOptions } from 'puppeteer';
import { DiagramEntry, DiagramRenderer, RenderFailure, RenderResult } from '../application';
import { MERMAID_CONFIG } from './diagram-palette';
import { readDefinition } from './read-definition';

export interface MermaidRendererOptions {
  /** Puppeteer launch options, merged over mermaid-cli's own default of `headless: 'shell'`. */
  readonly puppeteerConfig?: LaunchOptions;
}

/**
 * Mermaid's C4 layout wraps rows at `screen.availWidth`, which headless Chrome sets to 800px unless
 * `--window-size` says otherwise; a wide window lets C4 shapes sit side by side.
 */
const RENDER_WINDOW_SIZE = '--window-size=1600,1067';

/** One open headless browser that renders diagrams with mermaid-cli into `outputDir/<name>.svg` until closed. */
export class MermaidSession implements DiagramRenderer {
  private constructor(
    private readonly browser: Browser,
    private readonly outputDir: string
  ) {}

  static async open(outputDir: string, options: MermaidRendererOptions = {}): Promise<MermaidSession> {
    const { default: puppeteer } = await import('puppeteer');
    // Ours comes first so that a --window-size in the user's args wins (Chrome keeps the last copy).
    const args = [RENDER_WINDOW_SIZE, ...(options.puppeteerConfig?.args ?? [])];
    const browser = await puppeteer.launch({ headless: 'shell', ...options.puppeteerConfig, args });
    return new MermaidSession(browser, outputDir);
  }

  async render(entries: readonly DiagramEntry[]): Promise<RenderResult> {
    await fs.ensureDir(this.outputDir);
    // mermaid-cli is ESM-only; with module Node16 tsc emits a real import() here, not a require().
    const { renderMermaid } = await import('@mermaid-js/mermaid-cli');

    const svgPaths: string[] = [];
    const failures: RenderFailure[] = [];
    for (const entry of entries) {
      try {
        const definition = await readDefinition(entry);
        const { data } = await renderMermaid(this.browser, definition, 'svg', {
          backgroundColor: 'transparent',
          mermaidConfig: MERMAID_CONFIG
        });
        const outputPath = path.join(this.outputDir, `${entry.name}.svg`);
        await fs.writeFile(outputPath, Buffer.from(data));
        svgPaths.push(outputPath);
      } catch (error) {
        failures.push({ name: entry.name, message: error instanceof Error ? error.message : String(error) });
      }
    }
    return { svgPaths, failures };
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

  async render(entries: readonly DiagramEntry[]): Promise<RenderResult> {
    const session = await MermaidSession.open(this.outputDir, this.options);
    try {
      return await session.render(entries);
    } finally {
      await session.close();
    }
  }
}

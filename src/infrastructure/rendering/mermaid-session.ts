import * as path from 'path';
import * as fs from 'fs-extra';
import type { Browser, LaunchOptions } from 'puppeteer';
import { DiagramEntry, DiagramRenderer, RenderFailure, RenderResult } from '../../application';
import { MERMAID_CONFIG } from '../theme';
import { errorMessage } from '../error-message';
import { readDefinition } from './read-definition';

export interface MermaidSessionOptions {
  /** Puppeteer launch options, merged over mermaid-cli's own default of `headless: 'shell'`. */
  readonly puppeteerConfig?: LaunchOptions;
}

/**
 * Mermaid's C4 layout wraps rows at `screen.availWidth`, which headless Chrome sets to 800px unless
 * `--window-size` says otherwise; a wide window lets C4 shapes sit side by side.
 */
const RENDER_WINDOW_SIZE = '--window-size=1600,1067';

/** Diagrams rendered at once, each in its own page; more gains little time and costs memory. */
const PARALLEL_RENDERS = 4;

type RenderOutcome = { readonly svgPath: string } | { readonly failure: RenderFailure };

/** One open headless browser that renders diagrams with mermaid-cli into `outputDir/<name>.svg` until closed. */
export class MermaidSession implements DiagramRenderer {
  private constructor(
    private readonly browser: Browser,
    private readonly outputDir: string
  ) {}

  static async open(outputDir: string, options: MermaidSessionOptions = {}): Promise<MermaidSession> {
    const { default: puppeteer } = await import('puppeteer');
    // Ours comes first so that a --window-size in the user's args wins (Chrome keeps the last copy).
    const args = [RENDER_WINDOW_SIZE, ...(options.puppeteerConfig?.args ?? [])];
    const browser = await puppeteer.launch({ headless: 'shell', ...options.puppeteerConfig, args });
    return new MermaidSession(browser, outputDir);
  }

  async render(entries: readonly DiagramEntry[]): Promise<RenderResult> {
    await fs.ensureDir(this.outputDir);
    const outcomes: RenderOutcome[] = [];
    for (let start = 0; start < entries.length; start += PARALLEL_RENDERS) {
      const batch = entries.slice(start, start + PARALLEL_RENDERS);
      outcomes.push(...(await Promise.all(batch.map((entry) => this.renderEntry(entry)))));
    }
    return {
      svgPaths: outcomes.flatMap((outcome) => ('svgPath' in outcome ? [outcome.svgPath] : [])),
      failures: outcomes.flatMap((outcome) => ('failure' in outcome ? [outcome.failure] : []))
    };
  }

  private async renderEntry(entry: DiagramEntry): Promise<RenderOutcome> {
    // mermaid-cli is ESM-only; with module Node16 tsc emits a real import() here, not a require().
    const { renderMermaid } = await import('@mermaid-js/mermaid-cli');
    try {
      const definition = await readDefinition(entry);
      const { data } = await renderMermaid(this.browser, definition, 'svg', {
        backgroundColor: 'transparent',
        mermaidConfig: MERMAID_CONFIG
      });
      const svgPath = path.join(this.outputDir, `${entry.name}.svg`);
      await fs.writeFile(svgPath, Buffer.from(data));
      return { svgPath };
    } catch (error) {
      return { failure: { name: entry.name, message: errorMessage(error) } };
    }
  }

  async close(): Promise<void> {
    await this.browser.close();
  }
}

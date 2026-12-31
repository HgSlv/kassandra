import * as path from 'path';
import * as fs from 'fs-extra';
import type { Browser, LaunchOptions } from 'puppeteer';
import { DiagramEntry, DiagramRenderer, RenderFailure, RenderResult } from '../../ports';
import { MERMAID_CONFIG } from '../theme';
import { errorMessage } from '../error-message';
import { FlowchartPage } from './flowchart-page';
import { readMermaidSource } from './read-mermaid-source';

export interface MermaidSessionOptions {
  /** Merged over mermaid-cli's own default of `headless: 'shell'`. */
  readonly puppeteerConfig?: LaunchOptions;
}

/** Mermaid's C4 layout wraps rows at `screen.availWidth`, which headless Chrome otherwise sets to 800px. */
const RENDER_WINDOW_SIZE = '--window-size=1600,1067';

/** More gains little time and costs memory: each renders in its own page. */
const PARALLEL_RENDERS = 4;

type RenderOutcome = { readonly svgPath: string } | { readonly failure: RenderFailure };

/** One warm headless browser, open until closed. */
export class MermaidSession implements DiagramRenderer {
  private readonly flowchartPageByRenderer: Promise<FlowchartPage>[] = [];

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
    const queue = entries.entries();
    const renderers = Array.from({ length: PARALLEL_RENDERS }, async (_, rendererIndex) => {
      for (const [index, entry] of queue) outcomes[index] = await this.renderEntry(entry, rendererIndex);
    });
    await Promise.all(renderers);
    return {
      svgPaths: outcomes.flatMap((outcome) => ('svgPath' in outcome ? [outcome.svgPath] : [])),
      failures: outcomes.flatMap((outcome) => ('failure' in outcome ? [outcome.failure] : []))
    };
  }

  private async renderEntry(entry: DiagramEntry, rendererIndex: number): Promise<RenderOutcome> {
    try {
      const svg = await (entry.mermaidSource === undefined
        ? this.drawAnyDiagram(await readMermaidSource(entry))
        : this.drawFlowchart(entry.mermaidSource, rendererIndex));
      const svgPath = path.join(this.outputDir, `${entry.name}.svg`);
      await fs.writeFile(svgPath, svg);
      return { svgPath };
    } catch (error) {
      return { failure: { name: entry.name, message: errorMessage(error) } };
    }
  }

  private async drawAnyDiagram(mermaidSource: string): Promise<Uint8Array> {
    // mermaid-cli is ESM-only, and tsc keeps this a real import() under module node20.
    const { renderMermaid } = await import('@mermaid-js/mermaid-cli');
    const { data } = await renderMermaid(this.browser, mermaidSource, 'svg', {
      backgroundColor: 'transparent',
      mermaidConfig: MERMAID_CONFIG
    });
    return data;
  }

  /** Every diagram that Kassandra writes itself is a flowchart. */
  private async drawFlowchart(mermaidSource: string, rendererIndex: number): Promise<string> {
    const page = (this.flowchartPageByRenderer[rendererIndex] ??= FlowchartPage.open(this.browser));
    return (await page).draw(mermaidSource);
  }

  async close(): Promise<void> {
    await this.browser.close();
  }
}

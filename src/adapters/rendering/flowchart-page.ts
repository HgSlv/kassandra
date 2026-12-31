import { createRequire } from 'module';
import * as path from 'path';
import { pathToFileURL } from 'url';
import type { Mermaid } from 'mermaid';
import type { Browser, Page } from 'puppeteer';
import { MERMAID_CONFIG } from '../theme';

/** What the page has once Mermaid is loaded into it. */
interface PageGlobals {
  readonly mermaid: Mermaid;
}

/**
 * Draws many flowcharts in one page. mermaid-cli opens a page and loads Mermaid and its plugins for each diagram,
 * which takes minutes for the hundreds of small flowcharts in a code map. The SVGs are the same.
 */
export class FlowchartPage {
  private lastDrawing: Promise<unknown> = Promise.resolve();

  private constructor(private readonly page: Page) {}

  static async open(browser: Browser): Promise<FlowchartPage> {
    const { resolve } = createRequire(__filename);
    const page = await browser.newPage();
    // mermaid-cli's page brings the fonts and styles that its own diagrams are measured with.
    const cliPage = path.join(path.dirname(resolve('@mermaid-js/mermaid-cli')), '..', 'dist', 'index.html');
    await page.goto(pathToFileURL(cliPage).href);
    await page.addScriptTag({ path: path.join(path.dirname(resolve('mermaid')), 'mermaid.min.js') });
    await page.evaluate(
      async (config) => {
        await Promise.all(Array.from(document.fonts, (font) => font.load()));
        (globalThis as unknown as PageGlobals).mermaid.initialize({ startOnLoad: false, ...config });
      },
      // `strict` is already Mermaid's default, but it is what keeps scripts out of the SVG.
      { ...MERMAID_CONFIG, securityLevel: 'strict' as const }
    );
    return new FlowchartPage(page);
  }

  /** One at a time, because Mermaid measures each diagram inside the page. */
  draw(mermaidSource: string): Promise<string> {
    const drawing = this.lastDrawing.then(() => this.drawNow(mermaidSource));
    this.lastDrawing = drawing.catch(() => undefined);
    return drawing;
  }

  private drawNow(mermaidSource: string): Promise<string> {
    return this.page.evaluate(async (source) => {
      const { mermaid } = globalThis as unknown as PageGlobals;
      const container = document.querySelector('#container') ?? document.body;
      const { svg } = await mermaid.render('my-svg', source, container);
      container.innerHTML = svg;
      const element = container.querySelector('svg');
      if (!element) throw new Error('Mermaid drew nothing');
      element.style.backgroundColor = 'transparent';
      return new XMLSerializer().serializeToString(element);
    }, mermaidSource);
  }
}

import { createRequire } from 'module';
import * as path from 'path';
import { pathToFileURL } from 'url';
import type { Mermaid } from 'mermaid';
import type { Browser, Page } from 'puppeteer';
import { MERMAID_CONFIG } from '../theme';

interface PageWithMermaid {
  readonly mermaid: Mermaid;
}

/** mermaid-cli loads Mermaid again for each diagram, which takes minutes for the hundreds in a code map. */
export class FlowchartPage {
  private constructor(private readonly page: Page) {}

  static async open(browser: Browser): Promise<FlowchartPage> {
    const { resolve } = createRequire(__filename);
    const page = await browser.newPage();
    // mermaid-cli's page brings the fonts and styles that its own diagrams are measured with.
    const cliPage = path.join(path.dirname(resolve('@mermaid-js/mermaid-cli')), '..', 'dist', 'index.html');
    await page.goto(pathToFileURL(cliPage).href);
    await page.addScriptTag({ path: path.join(path.dirname(resolve('mermaid')), 'mermaid.min.js') });
    await page.evaluate(async (config) => {
      await Promise.all(Array.from(document.fonts, (font) => font.load()));
      (globalThis as unknown as PageWithMermaid).mermaid.initialize({ startOnLoad: false, ...config });
    }, MERMAID_CONFIG);
    return new FlowchartPage(page);
  }

  /** Wait for one drawing before asking for the next: Mermaid measures each diagram inside the page. */
  draw(mermaidSource: string): Promise<string> {
    return this.page.evaluate(async (source) => {
      const { mermaid } = globalThis as unknown as PageWithMermaid;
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

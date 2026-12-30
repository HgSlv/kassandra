import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Browser, Page } from 'puppeteer' with { 'resolution-mode': 'import' };
import { MermaidSession } from '../../../src/adapters';
import { RecordedBuild, recordBuild } from '../../record-build';
import { repoPuppeteerConfig } from '../../repo';
import { WindowSize } from './screen-box';

export async function launchBrowser(): Promise<Browser> {
  const { default: puppeteer } = await import('puppeteer');
  return puppeteer.launch({ headless: 'shell', ...(await repoPuppeteerConfig()) });
}

export async function openSvg(browser: Browser, svgPath: string, size: WindowSize): Promise<Page> {
  const page = await browser.newPage();
  await page.setViewport({ width: size.width, height: size.height });
  // tsx wraps named functions in `__name(...)`, also inside `page.evaluate` callbacks.
  await page.evaluateOnNewDocument('globalThis.__name = (fn) => fn');
  await page.goto(pathToFileURL(svgPath).href, { waitUntil: 'load' });
  return page;
}

/** The active diagram while no child is the target. */
export const ROOT_VIEW = null;

export function diagramTargets(svg: string): string[] {
  return [...new Set([...svg.matchAll(/href="#(diagram-[^"]+)"/g)].map((match) => match[1]))];
}

/** `sources` holds Mermaid text by diagram name; the root is `root`. */
export async function buildFromSources(sources: Record<string, string>, workDir: string): Promise<RecordedBuild> {
  const sourceDir = path.join(workDir, 'sources');
  fs.mkdirSync(sourceDir);
  for (const [name, source] of Object.entries(sources)) {
    fs.writeFileSync(path.join(sourceDir, `${name}.mmd`), source);
  }
  const session = await MermaidSession.open(path.join(workDir, 'rendered'), {
    puppeteerConfig: await repoPuppeteerConfig()
  });
  try {
    return await recordBuild(sourceDir, 'root', session);
  } finally {
    await session.close();
  }
}

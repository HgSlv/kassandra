import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Browser, Page } from 'puppeteer';
import { MermaidSession } from '../../../src/infrastructure';
import { RecordedBuild, recordBuild } from '../../record-build';
import { repoPuppeteerConfig } from '../../repo';
import { WindowSize } from './screen-box';

/** Headless Chrome with the repository's puppeteer-config.json, as the CLI launches it. */
export async function launchBrowser(): Promise<Browser> {
  const { default: puppeteer } = await import('puppeteer');
  return puppeteer.launch({ headless: 'shell', ...(await repoPuppeteerConfig()) });
}

/**
 * Opens `svgPath` as a standalone SVG document (file:// URL) in a window of `size`. tsx (esbuild
 * keepNames) wraps named functions in `__name(...)`, also inside `page.evaluate` callbacks, so the
 * page gets an identity `__name`.
 */
export async function openSvg(browser: Browser, svgPath: string, size: WindowSize): Promise<Page> {
  const page = await browser.newPage();
  await page.setViewport({ width: size.width, height: size.height });
  await page.evaluateOnNewDocument('globalThis.__name = (fn) => fn');
  await page.goto(pathToFileURL(svgPath).href, { waitUntil: 'load' });
  return page;
}

/** The active diagram while no child is the target. */
export const ROOT_VIEW = null;

/** Every `href="#..."` diagram target in the SVG, in first-appearance order. */
export function diagramTargets(svg: string): string[] {
  return [...new Set([...svg.matchAll(/href="#(diagram-[^"]+)"/g)].map((match) => match[1]))];
}

/** Builds Mermaid sources (by diagram name, one of them `root`) in new directories below `workDir`, as the CLI does. */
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

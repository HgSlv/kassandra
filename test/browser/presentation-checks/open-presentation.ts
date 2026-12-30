import { pathToFileURL } from 'node:url';
import type { Browser, Page } from 'puppeteer';
import { Diagram, PresentationPlan, planPresentation, resolveLinkManifest } from '../../../src/domain';
import { CheerioSvgParser, FsLinkManifestSource, SvgPresentationEmitter } from '../../../src/infrastructure';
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

/** Every `href="#..."` diagram target in the SVG, in first-appearance order. */
export function diagramTargets(svg: string): string[] {
  return [...new Set([...svg.matchAll(/href="#(diagram-[^"]+)"/g)].map((match) => match[1]))];
}

/** The presentation of rendered diagrams and the plan it was emitted from. */
export interface CompiledPresentation {
  readonly svg: string;
  readonly plan: PresentationPlan;
  readonly diagrams: readonly Diagram[];
}

/**
 * Compiles rendered diagram SVGs (in catalog order) with the real parser, link manifest,
 * planner and emitter, as BuildPresentation does after rendering.
 */
export async function compilePresentation(
  svgPaths: readonly string[],
  manifestDir: string,
  rootName: string
): Promise<CompiledPresentation> {
  const parsed = await new CheerioSvgParser().parse(svgPaths);
  const manifest = await new FsLinkManifestSource(manifestDir).load();
  const plan = planPresentation(parsed.diagrams, rootName, resolveLinkManifest(manifest, parsed.diagrams));
  return { svg: new SvgPresentationEmitter().emit(parsed, plan), plan, diagrams: parsed.diagrams };
}

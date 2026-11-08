import path from 'node:path';
import type { LaunchOptions } from 'puppeteer';
import { readPuppeteerConfig } from '../src/infrastructure';

export const repoRoot = path.resolve(__dirname, '..');

/** Headless Chrome launch options of the repository's puppeteer-config.json, as the CLI is run with it. */
export const repoPuppeteerConfig = (): Promise<LaunchOptions> =>
  readPuppeteerConfig(path.join(repoRoot, 'puppeteer-config.json'));

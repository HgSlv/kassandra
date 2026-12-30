import path from 'node:path';
import { readPuppeteerConfig } from '../src/infrastructure';

export const repoRoot = path.resolve(__dirname, '..');

/** Headless Chrome launch options of the repository's puppeteer-config.json, as the CLI is run with it. */
export const repoPuppeteerConfig = () => readPuppeteerConfig(path.join(repoRoot, 'puppeteer-config.json'));

/** Why the tests that need a real browser are skipped, or false when they are asked for. */
export const skipE2e = process.env.KASSANDRA_E2E !== '1' && 'set KASSANDRA_E2E=1 to run';

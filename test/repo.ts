import path from 'node:path';
import { readPuppeteerConfig } from '../src/infrastructure';

export const repoRoot = path.resolve(__dirname, '..');

export const repoPuppeteerConfig = () => readPuppeteerConfig(path.join(repoRoot, 'puppeteer-config.json'));

/** The reason to skip, or false when browser tests are asked for. */
export const skipE2e = process.env.KASSANDRA_E2E !== '1' && 'set KASSANDRA_E2E=1 to run';

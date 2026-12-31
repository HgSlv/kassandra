import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readPuppeteerConfig } from '../src/adapters';

export const repoRoot = path.resolve(__dirname, '..');

export const repoPuppeteerConfig = () => readPuppeteerConfig(path.join(repoRoot, 'puppeteer-config.json'));

/** The reason to skip, or false when browser tests are asked for. */
export const skipE2e = process.env.KASSANDRA_E2E !== '1' && 'set KASSANDRA_E2E=1 to run';

export async function withTemporaryDir(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kassandra-test-'));
  try {
    await run(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

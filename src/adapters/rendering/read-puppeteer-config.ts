import * as fs from 'fs-extra';
import * as path from 'path';
import type { LaunchOptions } from 'puppeteer' with { 'resolution-mode': 'import' };

export async function readPuppeteerConfig(configPath: string | undefined): Promise<LaunchOptions | undefined> {
  return configPath ? ((await fs.readJson(path.resolve(configPath))) as LaunchOptions) : undefined;
}

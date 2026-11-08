import * as fs from 'fs-extra';
import * as path from 'path';
import type { LaunchOptions } from 'puppeteer';

/** Puppeteer launch options from a JSON file, or undefined when no file is given. */
export async function readPuppeteerConfig(configPath: string): Promise<LaunchOptions>;
export async function readPuppeteerConfig(configPath: string | undefined): Promise<LaunchOptions | undefined>;
export async function readPuppeteerConfig(configPath: string | undefined): Promise<LaunchOptions | undefined> {
  return configPath ? ((await fs.readJson(path.resolve(configPath))) as LaunchOptions) : undefined;
}

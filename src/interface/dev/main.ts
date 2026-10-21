import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { LaunchOptions } from 'puppeteer';
import { parseArgs } from 'util';
import { startDevServer } from './dev-server';

const usage =
  'Usage: tsx src/interface/dev/main.ts <input-dir> [-r root] [-p puppeteer-config.json] [--port 3000] [-o output.svg]';

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      root: { type: 'string', short: 'r', default: 'main' },
      'puppeteer-config': { type: 'string', short: 'p' },
      port: { type: 'string', default: '3000' },
      output: { type: 'string', short: 'o' }
    }
  });

  const [inputDir] = positionals;
  const port = Number(values.port);
  if (positionals.length !== 1 || !Number.isInteger(port) || port < 0) {
    throw new Error(usage);
  }

  const puppeteerConfigPath = values['puppeteer-config'];
  const puppeteerConfig = puppeteerConfigPath
    ? (JSON.parse(await fs.promises.readFile(path.resolve(puppeteerConfigPath), 'utf-8')) as LaunchOptions)
    : undefined;

  const server = await startDevServer({
    inputDir,
    rootName: values.root,
    port,
    puppeteerConfig,
    outputPath: values.output
  });
  console.log(`Kassandra dev: http://localhost:${server.port}  (watching ${path.resolve(inputDir)})`);

  let stopping = false;
  const stop = (signal: NodeJS.Signals) => {
    // npm and tsx may relay the same signal again; one shutdown is enough.
    if (stopping) {
      return;
    }
    stopping = true;
    server.close().then(
      () => process.exit(128 + os.constants.signals[signal]),
      (error: unknown) => {
        console.error(error);
        process.exit(1);
      }
    );
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  process.on('SIGHUP', stop);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

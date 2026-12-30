import * as fs from 'fs';
import * as http from 'http';
import { AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';
import type { LaunchOptions } from 'puppeteer' with { 'resolution-mode': 'import' };
import { errorMessage, MermaidSession } from '../../adapters';
import { devPageHtml } from './dev-page';
import { LivePresentation } from './live-presentation';
import { isWatchedFile, RebuildScheduler } from './rebuild-scheduler';

const REBUILD_DEBOUNCE_MS = 150;

export interface DevServerOptions {
  readonly inputDir: string;
  readonly rootName: string;
  readonly port: number;
  readonly puppeteerConfig?: LaunchOptions;
  readonly mirrorPath?: string;
  readonly log?: (line: string) => void;
  readonly logError?: (line: string) => void;
}

export interface DevServer {
  readonly port: number;
  close(): Promise<void>;
}

function answerRequest(
  request: http.IncomingMessage,
  response: http.ServerResponse,
  presentation: LivePresentation
): void {
  const { pathname } = new URL(request.url ?? '/', 'http://localhost');
  if (request.method !== 'GET') {
    response.writeHead(405).end();
  } else if (pathname === '/') {
    response
      .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' })
      .end(devPageHtml);
  } else if (pathname === '/presentation.svg') {
    if (presentation.svg === undefined) {
      response
        .writeHead(503, { 'Content-Type': 'text/plain' })
        .end(presentation.lastError ?? 'No successful build yet');
    } else {
      response.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-cache' }).end(presentation.svg);
    }
  } else if (pathname === '/events') {
    presentation.connectBrowser(response);
  } else {
    response.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
  }
}

function rebuildOnChange(
  inputDir: string,
  presentation: LivePresentation,
  logError: (line: string) => void
): () => Promise<void> {
  const scheduler = new RebuildScheduler(() => presentation.build('rebuilt'), REBUILD_DEBOUNCE_MS);
  const watcher = fs.watch(inputDir, { recursive: true }, (_event, filename) => {
    if (isWatchedFile(filename)) {
      scheduler.request();
    }
  });
  watcher.on('error', (error) => logError(`watch failed: ${errorMessage(error)}`));
  const stopRebuilding = async (): Promise<void> => {
    watcher.close();
    await scheduler.close();
  };
  return stopRebuilding;
}

/** The system chooses the port when `port` is 0. */
const listenOnPort = (server: http.Server, port: number): Promise<number> =>
  new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, () => {
      server.off('error', reject);
      resolve((server.address() as AddressInfo).port);
    });
  });

export async function startDevServer(options: DevServerOptions): Promise<DevServer> {
  const { rootName, mirrorPath, log = console.log, logError = console.error } = options;
  const inputDir = path.resolve(options.inputDir);
  const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'kassandra-dev-'));
  const removeTempDir = () => fs.promises.rm(tempDir, { recursive: true, force: true });

  const session = await MermaidSession.open(path.join(tempDir, 'rendered'), {
    // The dev entry handles signals and closes this browser itself.
    puppeteerConfig: { handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false, ...options.puppeteerConfig }
  }).catch(async (error: unknown) => {
    await removeTempDir();
    throw error;
  });
  const renderedDir = path.join(tempDir, 'diagrams');
  const presentation = new LivePresentation({ inputDir, rootName, session, renderedDir, mirrorPath, log, logError });
  await presentation.build('built');

  const stopRebuilding = rebuildOnChange(inputDir, presentation, logError);
  const server = http.createServer((request, response) => answerRequest(request, response, presentation));

  let closing: Promise<void> | undefined;
  const close = (): Promise<void> => {
    closing ??= (async () => {
      await stopRebuilding();
      presentation.disconnectBrowsers();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await session.close();
      await removeTempDir();
    })();
    return closing;
  };

  try {
    return { port: await listenOnPort(server, options.port), close };
  } catch (error) {
    await close();
    throw error;
  }
}

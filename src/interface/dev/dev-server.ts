import * as fs from 'fs';
import * as http from 'http';
import { AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';
import { performance } from 'perf_hooks';
import type { LaunchOptions } from 'puppeteer';
import { BuildPresentation, DiagramRenderer, PresentationWriter } from '../../application';
import {
  CachingRenderer,
  CheerioSvgParser,
  FsDiagramSource,
  FsLinkManifestSource,
  FsPresentationWriter,
  MermaidSession,
  SvgPresentationEmitter
} from '../../infrastructure';
import { devPageHtml } from './dev-page';
import { isWatchedFile, RebuildScheduler } from './rebuild-scheduler';

const REBUILD_DEBOUNCE_MS = 150;

export interface DevServerOptions {
  readonly inputDir: string;
  readonly rootName: string;
  readonly port: number;
  readonly puppeteerConfig?: LaunchOptions;
  /** Also write the presentation SVG here after every successful build. */
  readonly outputPath?: string;
  readonly log?: (line: string) => void;
  readonly logError?: (line: string) => void;
}

export interface DevServer {
  readonly port: number;
  close(): Promise<void>;
}

/** Keeps the latest presentation SVG in memory, optionally mirroring it to a file. */
class LatestSvgWriter implements PresentationWriter {
  svg: string | undefined;

  constructor(private readonly mirrorPath?: string) {}

  async write(_outputPath: string, svg: string): Promise<void> {
    if (this.mirrorPath) {
      await new FsPresentationWriter().write(this.mirrorPath, svg);
    }
    this.svg = svg;
  }
}

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const sseEvent = (name: string, data: object): string => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;

/**
 * Builds the presentation once, then serves it with a live-reload dev page and rebuilds on every
 * change to the input dir's diagrams, rendering only changed diagrams in one warm browser.
 */
export async function startDevServer(options: DevServerOptions): Promise<DevServer> {
  const log = options.log ?? ((line: string) => console.log(line));
  const logError = options.logError ?? ((line: string) => console.error(line));
  const inputDir = path.resolve(options.inputDir);
  const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'kassandra-dev-'));

  const session = await MermaidSession.open(path.join(tempDir, 'rendered'), {
    // Signals are handled by the dev entry, which closes this browser itself.
    puppeteerConfig: { handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false, ...options.puppeteerConfig }
  }).catch(async (error: unknown) => {
    await fs.promises.rm(tempDir, { recursive: true, force: true });
    throw error;
  });
  const cache = new CachingRenderer(session, path.join(tempDir, 'diagrams'));
  // A build can render twice (the diagrams, then a generated overview); the log counts both.
  const buildStats = { rendered: 0, cached: 0 };
  const renderer: DiagramRenderer = {
    render: async (entries) => {
      const result = await cache.render(entries);
      buildStats.rendered += cache.lastRenderStats.rendered;
      buildStats.cached += cache.lastRenderStats.cached;
      return result;
    }
  };
  const writer = new LatestSvgWriter(options.outputPath && path.resolve(options.outputPath));
  const buildPresentation = new BuildPresentation({
    source: new FsDiagramSource(inputDir),
    linkManifest: new FsLinkManifestSource(inputDir),
    renderer,
    parser: new CheerioSvgParser(),
    emitter: new SvgPresentationEmitter(),
    writer
  });

  const sseClients = new Set<http.ServerResponse>();
  const broadcast = (event: string) => sseClients.forEach((client) => client.write(event));
  let latestSvg: string | undefined;
  let buildNumber = 0;
  let lastError: string | undefined;

  const build = async (verb: string): Promise<void> => {
    const startedAt = performance.now();
    buildStats.rendered = 0;
    buildStats.cached = 0;
    try {
      const { warnings } = await buildPresentation.execute({
        rootName: options.rootName,
        outputPath: options.outputPath ?? 'presentation.svg'
      });
      latestSvg = writer.svg;
      buildNumber += 1;
      lastError = undefined;
      const { rendered, cached } = buildStats;
      log(`${verb} in ${Math.round(performance.now() - startedAt)} ms (${rendered} rendered, ${cached} cached)`);
      warnings.forEach((warning) => log(`Warning: ${warning}`));
      broadcast(sseEvent('built', { build: buildNumber }));
    } catch (error) {
      lastError = errorMessage(error);
      logError(`build failed: ${lastError}`);
      broadcast(sseEvent('error', { message: lastError }));
    }
  };

  await build('built');

  const scheduler = new RebuildScheduler(() => build('rebuilt'), REBUILD_DEBOUNCE_MS);
  const watcher = fs.watch(inputDir, { recursive: true }, (_event, filename) => {
    if (isWatchedFile(filename)) {
      scheduler.request();
    }
  });
  watcher.on('error', (error) => logError(`watch failed: ${errorMessage(error)}`));

  const server = http.createServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://localhost');
    if (request.method !== 'GET') {
      response.writeHead(405).end();
    } else if (pathname === '/') {
      response
        .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' })
        .end(devPageHtml);
    } else if (pathname === '/presentation.svg') {
      if (latestSvg === undefined) {
        response.writeHead(503, { 'Content-Type': 'text/plain' }).end(lastError ?? 'No successful build yet');
      } else {
        response.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-cache' }).end(latestSvg);
      }
    } else if (pathname === '/events') {
      response.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive'
      });
      response.write(': connected\n\n');
      if (lastError !== undefined) {
        response.write(sseEvent('error', { message: lastError }));
      }
      sseClients.add(response);
      request.on('close', () => sseClients.delete(response));
    } else {
      response.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
    }
  });

  let closing: Promise<void> | undefined;
  const close = (): Promise<void> => {
    closing ??= (async () => {
      watcher.close();
      await scheduler.close();
      sseClients.forEach((client) => client.end());
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await session.close();
      await fs.promises.rm(tempDir, { recursive: true, force: true });
    })();
    return closing;
  };

  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(options.port, () => {
        server.off('error', reject);
        resolve();
      });
    });
  } catch (error) {
    await close();
    throw error;
  }

  return { port: (server.address() as AddressInfo).port, close };
}

import { ServerResponse } from 'http';
import * as path from 'path';
import { performance } from 'perf_hooks';
import { PresentationBuilder } from '../../application';
import { BuildPresentation, PresentationWriter } from '../../ports';
import {
  CachingRenderer,
  CheerioSvgParser,
  errorMessage,
  FsDiagramSource,
  FsLinkManifestSource,
  FsPresentationWriter,
  MermaidSession,
  SvgPresentationEmitter
} from '../../infrastructure';

export interface LivePresentationOptions {
  readonly inputDir: string;
  readonly rootName: string;
  readonly session: MermaidSession;
  readonly renderedDir: string;
  readonly mirrorPath?: string;
  readonly log: (line: string) => void;
  readonly logError: (line: string) => void;
}

/** Stands in for a path: `LatestSvgWriter` keeps the SVG in memory. */
const IN_MEMORY_PATH = 'presentation.svg';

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

const serverSentEvent = (name: string, data: object): string => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;

export class LivePresentation {
  private readonly renderer: CachingRenderer;
  private readonly writer: LatestSvgWriter;
  private readonly buildPresentation: BuildPresentation;
  private readonly browsers = new Set<ServerResponse>();
  private buildNumber = 0;
  private latestError: string | undefined;

  constructor(private readonly options: LivePresentationOptions) {
    this.renderer = new CachingRenderer(options.session, options.renderedDir);
    this.writer = new LatestSvgWriter(options.mirrorPath && path.resolve(options.mirrorPath));
    this.buildPresentation = new PresentationBuilder({
      source: new FsDiagramSource(options.inputDir),
      linkManifest: new FsLinkManifestSource(options.inputDir),
      renderer: this.renderer,
      parser: new CheerioSvgParser(),
      emitter: new SvgPresentationEmitter(),
      writer: this.writer
    });
  }

  /** Of the last successful build, even after a failed one. */
  get svg(): string | undefined {
    return this.writer.svg;
  }

  get lastError(): string | undefined {
    return this.latestError;
  }

  async build(verb: 'built' | 'rebuilt'): Promise<void> {
    const { rootName, log, logError } = this.options;
    const startedAt = performance.now();
    this.dropStatsOfFailedBuild();
    try {
      const { warnings } = await this.buildPresentation.execute({ rootName, outputPath: IN_MEMORY_PATH });
      this.buildNumber += 1;
      this.latestError = undefined;
      const { rendered, cached } = this.renderer.takeStats();
      log(`${verb} in ${Math.round(performance.now() - startedAt)} ms (${rendered} rendered, ${cached} cached)`);
      warnings.forEach((warning) => log(`Warning: ${warning}`));
      this.notifyBrowsers(serverSentEvent('built', { build: this.buildNumber }));
    } catch (error) {
      this.latestError = errorMessage(error);
      logError(`build failed: ${this.latestError}`);
      this.notifyBrowsers(serverSentEvent('error', { message: this.latestError }));
    }
  }

  connectBrowser(response: ServerResponse): void {
    response.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive'
    });
    response.write(': connected\n\n');
    if (this.latestError !== undefined) {
      response.write(serverSentEvent('error', { message: this.latestError }));
    }
    this.browsers.add(response);
    response.on('close', () => this.browsers.delete(response));
  }

  disconnectBrowsers(): void {
    this.browsers.forEach((browser) => browser.end());
  }

  private dropStatsOfFailedBuild(): void {
    this.renderer.takeStats();
  }

  private notifyBrowsers(event: string): void {
    this.browsers.forEach((browser) => browser.write(event));
  }
}

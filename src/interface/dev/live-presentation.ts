import { ServerResponse } from 'http';
import * as path from 'path';
import { performance } from 'perf_hooks';
import { BuildPresentation, PresentationWriter } from '../../application';
import {
  CachingRenderer,
  CheerioParsedDiagrams,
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
  /** Also write the presentation SVG here after every successful build. */
  readonly outputPath?: string;
  readonly log: (line: string) => void;
  readonly logError: (line: string) => void;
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

const serverSentEvent = (name: string, data: object): string => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;

/** The presentation of a directory as last built, and the browsers told about every build. */
export class LivePresentation {
  private readonly renderer: CachingRenderer;
  private readonly writer: LatestSvgWriter;
  private readonly buildPresentation: BuildPresentation<CheerioParsedDiagrams>;
  private readonly browsers = new Set<ServerResponse>();
  private buildNumber = 0;
  private latestError: string | undefined;

  constructor(private readonly options: LivePresentationOptions) {
    this.renderer = new CachingRenderer(options.session, options.renderedDir);
    this.writer = new LatestSvgWriter(options.outputPath && path.resolve(options.outputPath));
    this.buildPresentation = new BuildPresentation({
      source: new FsDiagramSource(options.inputDir),
      linkManifest: new FsLinkManifestSource(options.inputDir),
      renderer: this.renderer,
      parser: new CheerioSvgParser(),
      emitter: new SvgPresentationEmitter(),
      writer: this.writer
    });
  }

  /** The SVG of the last successful build, even after a failed one. */
  get svg(): string | undefined {
    return this.writer.svg;
  }

  /** Why the last build failed, or undefined when it succeeded. */
  get lastError(): string | undefined {
    return this.latestError;
  }

  async build(verb: 'built' | 'rebuilt'): Promise<void> {
    const { rootName, outputPath, log, logError } = this.options;
    const startedAt = performance.now();
    this.renderer.takeStats(); // drop what a build that failed part-way left behind
    try {
      const { warnings } = await this.buildPresentation.execute({
        rootName,
        outputPath: outputPath ?? 'presentation.svg'
      });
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

  /** Holds the response open as an event stream until the browser goes away. */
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

  private notifyBrowsers(event: string): void {
    this.browsers.forEach((browser) => browser.write(event));
  }
}

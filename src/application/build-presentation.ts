import {
  dropManifestLinksTo,
  findRepeatedLinks,
  findUnlinkedDiagrams,
  planPresentation,
  RepeatedLink,
  resolveLinkManifest
} from '../domain';
import {
  BuildProgress,
  DiagramRenderer,
  DiagramSource,
  LinkManifestSource,
  ParsedDiagrams,
  PresentationEmitter,
  PresentationWriter,
  SvgParser
} from './ports';

export interface BuildPresentationDependencies<TParsed extends ParsedDiagrams> {
  readonly source: DiagramSource;
  readonly linkManifest: LinkManifestSource;
  readonly renderer: DiagramRenderer;
  readonly parser: SvgParser<TParsed>;
  readonly emitter: PresentationEmitter<TParsed>;
  readonly writer: PresentationWriter;
  readonly progress?: BuildProgress;
}

export interface BuildPresentationRequest {
  readonly rootName: string;
  readonly outputPath: string;
}

export interface BuildPresentationResult {
  /** Non-fatal problems: diagrams that failed to render, diagrams no node links to, and diagrams linked from several nodes. */
  readonly warnings: readonly string[];
}

const firstLine = (message: string): string => message.split('\n')[0].trim();

const repeatedLinkWarning = ({ childName, placements }: RepeatedLink): string =>
  `diagram "${childName}" is linked from ${placements.length} nodes (${placements
    .map(({ parentName, nodeLabel }) => `${parentName}/${nodeLabel}`)
    .join(', ')}); zooming goes to the first placement`;

/** Renders every diagram, links them into one zoomable presentation and writes it out. */
export class BuildPresentation<TParsed extends ParsedDiagrams> {
  constructor(private readonly dependencies: BuildPresentationDependencies<TParsed>) {}

  async execute(request: BuildPresentationRequest): Promise<BuildPresentationResult> {
    const { source, linkManifest, renderer, parser, emitter, writer, progress } = this.dependencies;
    const report = (message: string) => progress?.report(message);

    report('Rendering Mermaid files...');
    const entries = await source.listDiagrams();
    const rawManifest = await linkManifest.load();
    const { svgPaths, failures } = await renderer.render(entries);
    report(`Rendered ${svgPaths.length} diagrams.`);

    const rootFailure = failures.find((failure) => failure.name === request.rootName);
    if (rootFailure) {
      throw new Error(`Root diagram "${rootFailure.name}" could not be rendered: ${firstLine(rootFailure.message)}`);
    }
    const { manifest, dropped: droppedManifestLinks } = dropManifestLinksTo(
      rawManifest,
      new Set(failures.map((failure) => failure.name))
    );

    report('Parsing SVGs...');
    const parsed = await parser.parse(svgPaths);

    report(`Compiling fractal SVG starting from root: ${request.rootName}...`);
    const explicitLinks = resolveLinkManifest(manifest, parsed.diagrams);
    const plan = planPresentation(parsed.diagrams, request.rootName, explicitLinks);
    const svg = emitter.emit(parsed, plan);

    await writer.write(request.outputPath, svg);

    const warnings = [
      ...failures.map(
        ({ name, message }) => `diagram "${name}" could not be rendered and was skipped: ${firstLine(message)}`
      ),
      ...droppedManifestLinks,
      ...findUnlinkedDiagrams(parsed.diagrams, plan).map(
        (name) => `diagram "${name}" is not linked from any node and will not be reachable`
      ),
      ...findRepeatedLinks(parsed.diagrams, plan).map(repeatedLinkWarning)
    ];
    return { warnings };
  }
}

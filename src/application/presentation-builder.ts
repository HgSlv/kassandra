import {
  buildOverviewSource,
  diagramNames,
  TitleByDiagramName,
  ExplicitLinks,
  findRepeatedLinks,
  findUnlinkedDiagrams,
  overviewDiagramName,
  planPresentation,
  PresentationPlan,
  RepeatedLink,
  resolveLinkManifest,
  selectOverviewMembers
} from '../domain';
import {
  BuildPresentation,
  BuildPresentationRequest,
  BuildPresentationResult,
  BuildProgress,
  DiagramRenderer,
  DiagramSource,
  LinkManifestSource,
  ParsedDiagrams,
  PresentationEmitter,
  PresentationWriter,
  SvgParser
} from '../ports';

export interface PresentationBuilderDependencies<TParsed extends ParsedDiagrams> {
  readonly source: DiagramSource;
  readonly linkManifest: LinkManifestSource;
  readonly renderer: DiagramRenderer;
  readonly parser: SvgParser<TParsed>;
  readonly emitter: PresentationEmitter<TParsed>;
  readonly writer: PresentationWriter;
  readonly progress?: BuildProgress;
}

const firstLine = (message: string): string => message.split('\n')[0].trim();

const repeatedLinkWarning = ({ childName, placements }: RepeatedLink): string =>
  `diagram "${childName}" is linked from ${placements.length} nodes (${placements
    .map(({ parentName, nodeLabel }) => `${parentName}/${nodeLabel}`)
    .join(', ')}); zooming goes to the first placement`;

export class PresentationBuilder<TParsed extends ParsedDiagrams> implements BuildPresentation {
  constructor(private readonly dependencies: PresentationBuilderDependencies<TParsed>) {}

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
    report('Parsing SVGs...');
    const firstParsed = await parser.parse(svgPaths);

    report(`Compiling fractal SVG starting from root: ${request.rootName}...`);
    const { links: explicitLinks, skippedLinkNotes } = resolveLinkManifest(
      rawManifest,
      firstParsed.diagrams,
      new Set(failures.map((failure) => failure.name))
    );
    const titleByName = new Map(entries.flatMap(({ name, title }) => (title === undefined ? [] : [[name, title]])));
    const firstPlan = planPresentation(firstParsed.diagrams, request.rootName, explicitLinks, titleByName);
    const {
      parsed,
      plan,
      warnings: overviewWarnings
    } = await this.withOverview({ parsed: firstParsed, plan: firstPlan }, svgPaths, explicitLinks, titleByName);
    const svg = emitter.emit(parsed, plan);

    await writer.write(request.outputPath, svg);

    const warnings = [
      ...failures.map(
        ({ name, message }) => `diagram "${name}" could not be rendered and was skipped: ${firstLine(message)}`
      ),
      ...skippedLinkNotes,
      ...overviewWarnings,
      ...findUnlinkedDiagrams(parsed.diagrams, plan).map(
        (name) => `diagram "${name}" is not linked from any node and will not be reachable`
      ),
      ...findRepeatedLinks(parsed.diagrams, plan).map(repeatedLinkWarning)
    ];
    return { warnings };
  }

  /** Puts a generated overview in front when the root cannot reach every diagram; the title stays the root's. */
  private async withOverview(
    presentation: { parsed: TParsed; plan: PresentationPlan },
    svgPaths: readonly string[],
    explicitLinks: ExplicitLinks,
    titleByName: TitleByDiagramName
  ): Promise<{ parsed: TParsed; plan: PresentationPlan; warnings: string[] }> {
    const { renderer, parser, progress } = this.dependencies;
    const { parsed, plan } = presentation;
    const { rootName, title } = plan;
    const orphanCount = findUnlinkedDiagrams(parsed.diagrams, plan).length;
    if (orphanCount === 0) return { ...presentation, warnings: [] };

    const members = selectOverviewMembers(parsed.diagrams, rootName, explicitLinks);
    const overviewName = overviewDiagramName(diagramNames(parsed.diagrams));
    progress?.report(`Rendering overview of ${members.length} diagrams...`);
    const overview = await renderer.render([{ name: overviewName, mermaidSource: buildOverviewSource(members) }]);
    if (overview.failures.length > 0) {
      const reason = firstLine(overview.failures[0].message);
      return {
        ...presentation,
        warnings: [`the overview of unlinked diagrams could not be rendered and was skipped: ${reason}`]
      };
    }

    const overviewParsed = await parser.parse([...svgPaths, ...overview.svgPaths]);
    const [subject, verb] = orphanCount === 1 ? ['diagram is', 'it is'] : ['diagrams are', 'they are'];
    return {
      parsed: overviewParsed,
      plan: { ...planPresentation(overviewParsed.diagrams, overviewName, explicitLinks, titleByName), title },
      warnings: [`${orphanCount} ${subject} not linked from "${rootName}"; ${verb} reachable from a generated overview`]
    };
  }
}

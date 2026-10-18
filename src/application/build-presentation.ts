import { planPresentation } from '../domain';
import {
  BuildProgress,
  DiagramRenderer,
  DiagramSource,
  ParsedDiagrams,
  PresentationEmitter,
  PresentationWriter,
  SvgParser
} from './ports';

export interface BuildPresentationDependencies<TParsed extends ParsedDiagrams> {
  readonly source: DiagramSource;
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

/** Renders every diagram, links them into one zoomable presentation and writes it out. */
export class BuildPresentation<TParsed extends ParsedDiagrams> {
  constructor(private readonly dependencies: BuildPresentationDependencies<TParsed>) {}

  async execute(request: BuildPresentationRequest): Promise<void> {
    const { source, renderer, parser, emitter, writer, progress } = this.dependencies;
    const report = (message: string) => progress?.report(message);

    report('Rendering Mermaid files...');
    const entries = await source.listDiagrams();
    const svgPaths = await renderer.render(entries);
    report(`Rendered ${svgPaths.length} diagrams.`);

    report('Parsing SVGs...');
    const parsed = await parser.parse(svgPaths);

    report(`Compiling fractal SVG starting from root: ${request.rootName}...`);
    const plan = planPresentation(parsed.diagrams, request.rootName);
    const svg = emitter.emit(parsed, plan);

    await writer.write(request.outputPath, svg);
  }
}

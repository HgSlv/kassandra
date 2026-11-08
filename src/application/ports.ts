import { Diagram, PresentationPlan } from '../domain';

/** One diagram source file, identified by the diagram name derived from it. */
export interface FileDiagramEntry {
  readonly name: string;
  readonly path: string;
  readonly definition?: undefined;
}

/** A diagram whose Mermaid source is generated rather than read from a file. */
export interface InlineDiagramEntry {
  readonly name: string;
  readonly definition: string;
  readonly path?: undefined;
}

export type DiagramEntry = FileDiagramEntry | InlineDiagramEntry;

/** Lists the diagram sources of a presentation, in presentation order. */
export interface DiagramSource {
  listDiagrams(): Promise<DiagramEntry[]>;
}

/** Loads the presentation's link manifest as parsed JSON, or undefined when there is none. */
export interface LinkManifestSource {
  load(): Promise<unknown>;
}

/** A diagram the renderer could not turn into SVG, and why. */
export interface RenderFailure {
  readonly name: string;
  readonly message: string;
}

/** The SVG paths of the diagrams that rendered, in the order given, and the ones that did not. */
export interface RenderResult {
  readonly svgPaths: string[];
  readonly failures: RenderFailure[];
}

/** Renders diagram sources to SVG files; a diagram that fails to render is reported, not thrown. */
export interface DiagramRenderer {
  render(entries: readonly DiagramEntry[]): Promise<RenderResult>;
}

/** Parsed diagrams; implementations may carry their own document handles for the emitter. */
export interface ParsedDiagrams {
  readonly diagrams: readonly Diagram[];
}

export interface SvgParser<TParsed extends ParsedDiagrams> {
  parse(svgPaths: readonly string[]): Promise<TParsed>;
}

/** Applies a presentation plan to parsed diagrams and serializes the resulting SVG. */
export interface PresentationEmitter<TParsed extends ParsedDiagrams> {
  emit(parsed: TParsed, plan: PresentationPlan): string;
}

export interface PresentationWriter {
  write(outputPath: string, svg: string): Promise<void>;
}

export interface BuildProgress {
  report(message: string): void;
}

import { Diagram, PresentationPlan } from '../domain';

export interface FileDiagramEntry {
  readonly name: string;
  readonly path: string;
  readonly mermaidSource?: undefined;
}

export interface GeneratedDiagramEntry {
  readonly name: string;
  readonly mermaidSource: string;
  readonly path?: undefined;
}

export type DiagramEntry = FileDiagramEntry | GeneratedDiagramEntry;

/** In presentation order. */
export interface DiagramSource {
  listDiagrams(): Promise<DiagramEntry[]>;
}

/** The parsed JSON, unchecked, or undefined when there is no manifest. */
export interface LinkManifestSource {
  load(): Promise<unknown>;
}

export interface RenderFailure {
  readonly name: string;
  readonly message: string;
}

/** `svgPaths` holds the diagrams that rendered, in the order given, each at `<name>.svg`. */
export interface RenderResult {
  readonly svgPaths: string[];
  readonly failures: RenderFailure[];
}

/** A diagram that fails to render is reported, not thrown. */
export interface DiagramRenderer {
  render(entries: readonly DiagramEntry[]): Promise<RenderResult>;
}

/** Implementations may carry their own document handles for the emitter. */
export interface ParsedDiagrams {
  readonly diagrams: readonly Diagram[];
}

export interface SvgParser<TParsed extends ParsedDiagrams> {
  parse(svgPaths: readonly string[]): Promise<TParsed>;
}

export interface PresentationEmitter<TParsed extends ParsedDiagrams> {
  emit(parsed: TParsed, plan: PresentationPlan): string;
}

export interface PresentationWriter {
  write(outputPath: string, svg: string): Promise<void>;
}

export interface BuildProgress {
  report(message: string): void;
}

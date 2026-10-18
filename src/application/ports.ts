import { Diagram, PresentationPlan } from '../domain';

/** One diagram source file, identified by the diagram name derived from it. */
export interface DiagramEntry {
  readonly name: string;
  readonly path: string;
}

/** Lists the diagram sources of a presentation, in presentation order. */
export interface DiagramSource {
  listDiagrams(): Promise<DiagramEntry[]>;
}

/** Loads the presentation's link manifest as parsed JSON, or undefined when there is none. */
export interface LinkManifestSource {
  load(): Promise<unknown>;
}

/** Renders diagram sources to SVG files, returning their paths in the order given. */
export interface DiagramRenderer {
  render(entries: readonly DiagramEntry[]): Promise<string[]>;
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

import { Diagram } from '../../domain';

/** Implementations may carry their own document handles for the emitter. */
export interface ParsedDiagrams {
  readonly diagrams: readonly Diagram[];
}

export interface SvgParser<TParsed extends ParsedDiagrams> {
  parse(svgPaths: readonly string[]): Promise<TParsed>;
}

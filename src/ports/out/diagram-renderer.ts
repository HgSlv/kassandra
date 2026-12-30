import { DiagramEntry } from './diagram-source';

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

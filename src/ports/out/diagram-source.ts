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

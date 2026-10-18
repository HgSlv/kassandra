import * as fs from 'fs-extra';
import * as path from 'path';
import { DiagramEntry, DiagramSource } from '../application';

const DIAGRAM_EXTENSION = '.mmd';

/** Presentation order of diagrams: default JavaScript string sort (UTF-16 code units) of their names. */
export function orderDiagramNames(names: readonly string[]): string[] {
  return [...names].sort();
}

const compareNames = (a: DiagramEntry, b: DiagramEntry): number => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/** Mermaid `.mmd` files of one directory, ordered by `orderDiagramNames`. */
export class FsDiagramSource implements DiagramSource {
  constructor(private readonly inputDir: string) {}

  async listDiagrams(): Promise<DiagramEntry[]> {
    const files = await fs.readdir(this.inputDir);
    const diagramFiles = files.filter((file) => file.endsWith(DIAGRAM_EXTENSION));

    if (diagramFiles.length === 0) {
      throw new Error(`No .mmd files found in ${this.inputDir}`);
    }

    return diagramFiles
      .map((file) => ({ name: file.replace(DIAGRAM_EXTENSION, ''), path: path.join(this.inputDir, file) }))
      .sort(compareNames);
  }
}

import * as fs from 'fs-extra';
import * as path from 'path';
import { DiagramEntry, DiagramSource } from '../../application';

export const DIAGRAM_EXTENSION = '.mmd';

/** Presentation order of diagrams: their names by UTF-16 code units, as the default JavaScript string sort does. */
const compareNames = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function orderDiagramNames(names: readonly string[]): string[] {
  return [...names].sort(compareNames);
}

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
      .sort((a, b) => compareNames(a.name, b.name));
  }
}

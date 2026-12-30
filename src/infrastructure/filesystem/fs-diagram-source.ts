import * as fs from 'fs-extra';
import * as path from 'path';
import { DiagramEntry, DiagramSource } from '../../application';

export const DIAGRAM_EXTENSION = '.mmd';

const byCodeUnits = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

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
      .sort((left, right) => byCodeUnits(left.name, right.name));
  }
}

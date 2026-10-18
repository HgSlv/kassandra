import { exec } from 'child_process';
import { promisify } from 'util';
import * as path from 'path';
import * as fs from 'fs-extra';
import { DiagramEntry, DiagramRenderer } from '../application';

const execAsync = promisify(exec);

/** Renders each diagram with mermaid-cli into `outputDir/<name>.svg`. */
export class MermaidRenderer implements DiagramRenderer {
  constructor(private readonly outputDir: string) {}

  async render(entries: readonly DiagramEntry[]): Promise<string[]> {
    await fs.ensureDir(this.outputDir);
    const generatedSvgs: string[] = [];

    for (const entry of entries) {
      const outputPath = path.join(this.outputDir, `${entry.name}.svg`);
      // npx mmdc resolves the locally installed mermaid-cli.
      await execAsync(`npx mmdc -i "${entry.path}" -o "${outputPath}" -b transparent`);
      generatedSvgs.push(outputPath);
    }

    return generatedSvgs;
  }
}

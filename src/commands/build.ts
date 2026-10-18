import { Command, Flags, Args } from '@oclif/core';
import * as path from 'path';
import * as fs from 'fs-extra';
import { renderMermaidFiles } from '../utils/renderer';
import { parseDiagrams, compileFractalSvg } from '../utils/compiler';

export default class Build extends Command {
  static description = 'Compile multiple Mermaid files into a single interactive SVG';

  static args = {
    input: Args.string({
      description: 'Directory containing .mmd files',
      required: true,
    }),
  };

  static flags = {
    output: Flags.string({
      char: 'o',
      description: 'Output SVG file path',
      default: 'output.svg',
    }),
    root: Flags.string({
      char: 'r',
      description: 'Name of the root diagram file (without extension)',
      default: 'main',
    }),
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(Build);
    const inputDir = path.resolve(args.input);
    const outputFile = path.resolve(flags.output);
    const tempDir = path.join(process.cwd(), '.kassandra-temp');

    this.log(`Building interactive SVG from ${inputDir}...`);

    try {
      // Step 1: Render Mermaid files to SVGs
      this.log('Rendering Mermaid files...');
      const svgPaths = await renderMermaidFiles(inputDir, tempDir);
      this.log(`Rendered ${svgPaths.length} diagrams.`);

      // Step 2: Parse SVGs
      this.log('Parsing SVGs...');
      const diagrams = await parseDiagrams(svgPaths);

      // Step 3: Compile Fractal SVG
      this.log(`Compiling fractal SVG starting from root: ${flags.root}...`);
      const { svg } = compileFractalSvg(diagrams, flags.root);

      // Step 4: Write output
      await fs.writeFile(outputFile, svg);
      this.log(`Successfully created ${outputFile}`);

    } catch (error: any) {
      this.error(`Build failed: ${error.message}`);
    } finally {
      // Cleanup temp directory
      if (await fs.pathExists(tempDir)) {
        await fs.remove(tempDir);
      }
    }
  }
}

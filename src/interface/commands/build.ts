import { Command, Flags, Args } from '@oclif/core';
import * as path from 'path';
import * as fs from 'fs-extra';
import { BuildPresentation } from '../../application';
import {
  CheerioSvgParser,
  FsDiagramSource,
  FsPresentationWriter,
  MermaidRenderer,
  SvgPresentationEmitter
} from '../../infrastructure';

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

    const buildPresentation = new BuildPresentation({
      source: new FsDiagramSource(inputDir),
      renderer: new MermaidRenderer(tempDir),
      parser: new CheerioSvgParser(),
      emitter: new SvgPresentationEmitter(),
      writer: new FsPresentationWriter(),
      progress: { report: (message) => this.log(message) },
    });

    try {
      await buildPresentation.execute({ rootName: flags.root, outputPath: outputFile });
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

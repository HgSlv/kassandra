import { Command, Flags, Args } from '@oclif/core';
import * as path from 'path';
import { errorMessage, FsDiagramSource, FsLinkManifestSource } from '../../adapters';
import { buildSvg } from '../build-svg';

export default class Build extends Command {
  static description = 'Compile multiple Mermaid files into a single interactive SVG';

  static args = {
    input: Args.string({
      description: 'Directory containing .mmd files',
      required: true
    })
  };

  static flags = {
    output: Flags.string({
      char: 'o',
      description: 'Output SVG file path',
      default: 'output.svg'
    }),
    root: Flags.string({
      char: 'r',
      description: 'Name of the root diagram file (without extension)',
      default: 'main'
    }),
    'puppeteer-config': Flags.string({
      char: 'p',
      description: 'Puppeteer launch options JSON, e.g. {"args":["--no-sandbox"]}'
    })
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(Build);
    const inputDir = path.resolve(args.input);

    this.log(`Building interactive SVG from ${inputDir}...`);
    try {
      await buildSvg({
        source: new FsDiagramSource(inputDir),
        linkManifest: new FsLinkManifestSource(inputDir),
        rootName: flags.root,
        outputPath: path.resolve(flags.output),
        puppeteerConfigPath: flags['puppeteer-config'],
        log: (line) => this.log(line),
        logWarning: (line) => this.logToStderr(line)
      });
    } catch (error) {
      this.error(`Build failed: ${errorMessage(error)}`);
    }
  }
}

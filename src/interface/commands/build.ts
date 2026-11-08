import { Command, Flags, Args } from '@oclif/core';
import * as path from 'path';
import * as fs from 'fs-extra';
import { BuildPresentation } from '../../application';
import {
  CheerioSvgParser,
  errorMessage,
  FsDiagramSource,
  FsLinkManifestSource,
  FsPresentationWriter,
  MermaidSession,
  readPuppeteerConfig,
  SvgPresentationEmitter
} from '../../infrastructure';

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
    const outputFile = path.resolve(flags.output);
    const tempDir = path.join(process.cwd(), '.kassandra-temp');

    const puppeteerConfig = await readPuppeteerConfig(flags['puppeteer-config']);

    this.log(`Building interactive SVG from ${inputDir}...`);

    let session: MermaidSession | undefined;
    try {
      session = await MermaidSession.open(tempDir, { puppeteerConfig });
      const buildPresentation = new BuildPresentation({
        source: new FsDiagramSource(inputDir),
        linkManifest: new FsLinkManifestSource(inputDir),
        renderer: session,
        parser: new CheerioSvgParser(),
        emitter: new SvgPresentationEmitter(),
        writer: new FsPresentationWriter(),
        progress: { report: (message) => this.log(message) }
      });
      const { warnings } = await buildPresentation.execute({ rootName: flags.root, outputPath: outputFile });
      warnings.forEach((warning) => this.logToStderr(`Warning: ${warning}`));
      this.log(`Successfully created ${outputFile}`);
    } catch (error) {
      this.error(`Build failed: ${errorMessage(error)}`);
    } finally {
      await session?.close();
      // Cleanup temp directory
      if (await fs.pathExists(tempDir)) {
        await fs.remove(tempDir);
      }
    }
  }
}

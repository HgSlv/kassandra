import { Command, Flags, Args } from '@oclif/core';
import * as path from 'path';
import { errorMessage, readCodeGraph } from '../../adapters';
import { mapCode } from '../../domain';
import { buildSvg } from '../build-svg';

/** Chrome opens a map of 250 diagrams in 3 seconds, and one of 700 in more than 40. */
const MOST_DIAGRAMS_QUICK_TO_OPEN = 300;

export default class MapCode extends Command {
  static description = 'Draw the code in a folder as a single interactive SVG, from folders down to functions';

  static args = {
    folder: Args.string({
      description: 'Folder of code, in a git repository',
      required: true
    })
  };

  static flags = {
    output: Flags.string({
      char: 'o',
      description: "Output SVG file path (default: the folder's name, in the current directory)"
    }),
    'puppeteer-config': Flags.string({
      char: 'p',
      description: 'Puppeteer launch options JSON, e.g. {"args":["--no-sandbox"]}'
    })
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(MapCode);
    const folder = path.resolve(args.folder);
    const folderName = path.basename(folder);

    this.log(`Reading the code in ${folder}...`);
    try {
      const { diagrams, links, rootName } = mapCode(await readCodeGraph(folder), folderName);
      await buildSvg({
        source: { listDiagrams: () => Promise.resolve([...diagrams]) },
        linkManifest: { load: () => Promise.resolve({ links }) },
        rootName,
        outputPath: path.resolve(flags.output ?? `${folderName}.svg`),
        puppeteerConfigPath: flags['puppeteer-config'],
        log: (line) => this.log(line),
        logWarning: (line) => this.logToStderr(line)
      });
      if (diagrams.length > MOST_DIAGRAMS_QUICK_TO_OPEN) {
        this.logToStderr(
          `Warning: ${diagrams.length} diagrams can take a browser a long time to open. Map a smaller folder for a quicker one.`
        );
      }
    } catch (error) {
      this.error(`Map failed: ${errorMessage(error)}`);
    }
  }
}

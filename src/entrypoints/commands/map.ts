import { Command, Flags, Args } from '@oclif/core';
import * as path from 'path';
import { errorMessage, readCodeGraph } from '../../adapters';
import { CrowdedFolder, mapCode, MAX_BOXES_PER_DIAGRAM } from '../../domain';
import { buildSvg } from '../build-svg';

const crowdedFoldersMessage = (crowdedFolders: readonly CrowdedFolder[]): string =>
  [
    `A diagram can hold ${MAX_BOXES_PER_DIAGRAM} boxes, and these folders need more. Group their files, or map a smaller folder:`,
    ...crowdedFolders.map(({ folder, boxCount }) => `  ${folder || '.'} has ${boxCount}`)
  ].join('\n');

export default class MapCode extends Command {
  static description = 'Draw the code in a folder as a single interactive SVG, one diagram per folder';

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
      const codeMap = mapCode(await readCodeGraph(folder), folderName);
      if (codeMap.crowdedFolders.length > 0) throw new Error(crowdedFoldersMessage(codeMap.crowdedFolders));

      await buildSvg({
        source: { listDiagrams: () => Promise.resolve([...codeMap.diagrams]) },
        linkManifest: { load: () => Promise.resolve({ links: codeMap.links }) },
        rootName: codeMap.rootName,
        outputPath: path.resolve(flags.output ?? `${folderName}.svg`),
        puppeteerConfigPath: flags['puppeteer-config'],
        log: (line) => this.log(line),
        logWarning: (line) => this.logToStderr(line)
      });
    } catch (error) {
      this.error(`Map failed: ${errorMessage(error)}`);
    }
  }
}

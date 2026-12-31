import * as os from 'os';
import * as path from 'path';
import { Flags } from '@oclif/core';
import * as fs from 'fs-extra';
import { PresentationBuilder } from '../application';
import {
  FsPresentationWriter,
  MermaidSession,
  MermaidSvgParser,
  readPuppeteerConfig,
  SvgPresentationEmitter
} from '../adapters';
import { DiagramSource, LinkManifestSource } from '../ports';

export const puppeteerConfigFlag = Flags.string({
  char: 'p',
  description: 'Puppeteer launch options JSON, e.g. {"args":["--no-sandbox"]}'
});

export interface SvgBuild {
  readonly source: DiagramSource;
  readonly linkManifest: LinkManifestSource;
  readonly rootName: string;
  readonly outputPath: string;
  readonly puppeteerConfigPath?: string;
  readonly log: (line: string) => void;
  readonly logWarning: (line: string) => void;
}

export async function buildSvg(build: SvgBuild): Promise<void> {
  const { source, linkManifest, rootName, outputPath, log, logWarning } = build;
  const puppeteerConfig = await readPuppeteerConfig(build.puppeteerConfigPath);
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kassandra-build-'));
  let session: MermaidSession | undefined;
  try {
    session = await MermaidSession.open(tempDir, { puppeteerConfig });
    const presentationBuilder = new PresentationBuilder({
      source,
      linkManifest,
      renderer: session,
      parser: new MermaidSvgParser(),
      emitter: new SvgPresentationEmitter(),
      writer: new FsPresentationWriter(),
      progress: { report: log }
    });
    const { warnings } = await presentationBuilder.execute({ rootName, outputPath });
    warnings.forEach((warning) => logWarning(`Warning: ${warning}`));
    log(`Successfully created ${outputPath}`);
  } finally {
    await session?.close();
    await fs.remove(tempDir);
  }
}

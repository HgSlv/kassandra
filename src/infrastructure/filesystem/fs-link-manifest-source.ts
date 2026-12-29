import * as fs from 'fs-extra';
import * as path from 'path';
import { LinkManifestSource } from '../../application';
import { LINK_MANIFEST_FILE } from '../../domain';
import { errorMessage } from '../error-message';

/** Reads `kassandra.json` from the diagram directory; a missing file means no manifest. */
export class FsLinkManifestSource implements LinkManifestSource {
  constructor(private readonly inputDir: string) {}

  async load(): Promise<unknown> {
    const manifestPath = path.join(this.inputDir, LINK_MANIFEST_FILE);
    if (!(await fs.pathExists(manifestPath))) return undefined;

    const content = await fs.readFile(manifestPath, 'utf-8');
    try {
      return JSON.parse(content);
    } catch (error) {
      throw new Error(`${manifestPath}: invalid JSON: ${errorMessage(error)}`, {
        cause: error
      });
    }
  }
}

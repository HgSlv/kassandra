import * as fs from 'fs-extra';
import { PresentationWriter } from '../../ports';

export class FsPresentationWriter implements PresentationWriter {
  async write(outputPath: string, svg: string): Promise<void> {
    await fs.writeFile(outputPath, svg);
  }
}

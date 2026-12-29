import * as fs from 'fs-extra';
import { PresentationWriter } from '../../application';

export class FsPresentationWriter implements PresentationWriter {
  async write(outputPath: string, svg: string): Promise<void> {
    await fs.writeFile(outputPath, svg);
  }
}

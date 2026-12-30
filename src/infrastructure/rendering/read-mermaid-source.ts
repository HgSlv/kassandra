import * as fs from 'fs-extra';
import { DiagramEntry } from '../../application';

export const readMermaidSource = (entry: DiagramEntry): Promise<string> =>
  entry.mermaidSource === undefined ? fs.readFile(entry.path, 'utf-8') : Promise.resolve(entry.mermaidSource);

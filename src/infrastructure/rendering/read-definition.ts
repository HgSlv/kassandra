import * as fs from 'fs-extra';
import { DiagramEntry } from '../../application';

/** The Mermaid source of an entry: its inline definition, else the text of its file. */
export const readDefinition = (entry: DiagramEntry): Promise<string> =>
  entry.definition === undefined ? fs.readFile(entry.path, 'utf-8') : Promise.resolve(entry.definition);

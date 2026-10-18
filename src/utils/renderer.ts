import { exec } from 'child_process';
import { promisify } from 'util';
import * as path from 'path';
import * as fs from 'fs-extra';

const execAsync = promisify(exec);

export async function renderMermaidFiles(inputDir: string, tempDir: string): Promise<string[]> {
  const files = await fs.readdir(inputDir);
  const mmdFiles = files.filter(f => f.endsWith('.mmd'));
  
  if (mmdFiles.length === 0) {
    throw new Error(`No .mmd files found in ${inputDir}`);
  }

  await fs.ensureDir(tempDir);
  const generatedSvgs: string[] = [];

  for (const file of mmdFiles) {
    const inputPath = path.join(inputDir, file);
    const name = file.replace('.mmd', '');
    const outputFileName = `${name}.svg`;
    const outputPath = path.join(tempDir, outputFileName);
    
    // Run mermaid-cli
    // Using npx mmdc to ensure it uses the locally installed version
    await execAsync(`npx mmdc -i "${inputPath}" -o "${outputPath}" -b transparent`);
    generatedSvgs.push(outputPath);
  }

  return generatedSvgs;
}

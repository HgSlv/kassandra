import { execFile } from 'child_process';
import * as path from 'path';
import { promisify } from 'util';
import * as fs from 'fs-extra';
import { errorMessage } from '../error-message';

const runFile = promisify(execFile);

async function git(folder: string, ...args: string[]): Promise<string> {
  const { stdout } = await runFile('git', ['-C', folder, ...args], { maxBuffer: Infinity });
  return stdout;
}

const gitReason = (error: unknown): string => {
  const said = error instanceof Error && 'stderr' in error ? String(error.stderr).trim() : '';
  return said || errorMessage(error);
};

async function findRepo(folder: string): Promise<{ repoDir: string; folderInRepo: string }> {
  try {
    const [repoDir, folderInRepo] = (await git(folder, 'rev-parse', '--show-toplevel', '--show-prefix')).split('\n');
    return { repoDir, folderInRepo };
  } catch (error) {
    throw new Error(`${folder} must be a folder in a git repository (${gitReason(error)})`, { cause: error });
  }
}

/** Links are left out: they could point outside the repository. So are files deleted but not yet committed. */
async function isRegularFile(filePath: string): Promise<boolean> {
  try {
    return (await fs.lstat(filePath)).isFile();
  } catch {
    return false;
  }
}

/** Git already applied the ignore files, and a `.codegraph` folder would pass for a finished index. */
const isLeftOut = (file: string): boolean => path.basename(file) === '.gitignore' || file.startsWith('.codegraph/');

/**
 * Copies the files that git tracks or would add, for the whole repository, so that imports from outside the folder's
 * own files still resolve. Returns the folder's place in the copy: empty for the top, else ending in `/`.
 */
export async function copyGitFiles(folder: string, copyDir: string): Promise<string> {
  const { repoDir, folderInRepo } = await findRepo(folder);
  const listing = await git(repoDir, 'ls-files', '-z', '--cached', '--others', '--exclude-standard');
  const files = new Set(listing.split('\0').filter((file) => file !== '' && !isLeftOut(file)));
  for (const file of files) {
    const original = path.join(repoDir, file);
    if (!(await isRegularFile(original))) continue;
    const copy = path.join(copyDir, file);
    await fs.ensureDir(path.dirname(copy));
    await fs.copyFile(original, copy, fs.constants.COPYFILE_FICLONE);
  }
  return folderInRepo;
}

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
  const stderr = error instanceof Error && 'stderr' in error ? String(error.stderr).trim() : '';
  return stderr || errorMessage(error);
};

async function findRepo(folder: string): Promise<{ repoDir: string; folderPrefix: string }> {
  try {
    const [repoDir, folderPrefix] = (await git(folder, 'rev-parse', '--show-toplevel', '--show-prefix')).split('\n');
    return { repoDir, folderPrefix };
  } catch (error) {
    throw new Error(`${folder} must be a folder in a git repository (${gitReason(error)})`, { cause: error });
  }
}

/** Git also lists links, which could point outside the repository, and deleted files that are not yet committed. */
async function isRegularFile(filePath: string): Promise<boolean> {
  try {
    return (await fs.lstat(filePath)).isFile();
  } catch {
    return false;
  }
}

/** Git already applied the ignore files, and a `.codegraph` folder would pass for a finished index. */
const isLeftOut = (file: string): boolean => path.basename(file) === '.gitignore' || file.startsWith('.codegraph/');

async function listTrackedAndNewFiles(repoDir: string): Promise<Set<string>> {
  const listing = await git(repoDir, 'ls-files', '-z', '--cached', '--others', '--exclude-standard');
  return new Set(listing.split('\0').filter((file) => file !== '' && !isLeftOut(file)));
}

/** Copies more than the folder, so that its imports from the rest of the repository still resolve. */
export async function copyRepoAround(folder: string, copyDir: string): Promise<{ folderPrefix: string }> {
  const { repoDir, folderPrefix } = await findRepo(folder);
  for (const file of await listTrackedAndNewFiles(repoDir)) {
    const original = path.join(repoDir, file);
    if (!(await isRegularFile(original))) continue;
    const copy = path.join(copyDir, file);
    await fs.ensureDir(path.dirname(copy));
    await fs.copyFile(original, copy, fs.constants.COPYFILE_FICLONE);
  }
  return { folderPrefix };
}

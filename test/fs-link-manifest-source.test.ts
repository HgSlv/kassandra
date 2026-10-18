import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FsLinkManifestSource } from '../src/infrastructure';

const withDir = async (run: (dir: string) => Promise<void>): Promise<void> => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kassandra-manifest-'));
  try {
    await run(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
};

describe('FsLinkManifestSource', () => {
  it('returns undefined when the directory has no kassandra.json', () =>
    withDir(async (dir) => {
      assert.equal(await new FsLinkManifestSource(dir).load(), undefined);
    }));

  it('returns the parsed JSON of kassandra.json', () =>
    withDir(async (dir) => {
      const manifest = { links: [{ diagram: 'main', node: 'Client', target: 'auth' }] };
      fs.writeFileSync(path.join(dir, 'kassandra.json'), JSON.stringify(manifest));
      assert.deepEqual(await new FsLinkManifestSource(dir).load(), manifest);
    }));

  it('names the file when kassandra.json is not valid JSON', () =>
    withDir(async (dir) => {
      const manifestPath = path.join(dir, 'kassandra.json');
      fs.writeFileSync(manifestPath, '{ "links": [ }');
      await assert.rejects(new FsLinkManifestSource(dir).load(), (error: Error) => {
        assert.ok(error.message.startsWith(`${manifestPath}: invalid JSON: `), error.message);
        return true;
      });
    }));
});

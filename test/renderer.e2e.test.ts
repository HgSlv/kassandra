import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MermaidSession } from '../src/adapters';
import { repoPuppeteerConfig, skipE2e } from './repo';

const withSession = async (run: (session: MermaidSession, workDir: string) => Promise<void>): Promise<void> => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kassandra-e2e-'));
  const session = await MermaidSession.open(path.join(workDir, 'out'), {
    puppeteerConfig: await repoPuppeteerConfig()
  });
  try {
    await run(session, workDir);
  } finally {
    await session.close();
    fs.rmSync(workDir, { recursive: true, force: true });
  }
};

describe('MermaidSession end to end (real headless Chrome)', { skip: skipE2e }, () => {
  it('reports a source mermaid cannot parse as a failure and renders the others', () =>
    withSession(async (session, workDir) => {
      const sources = [
        ['a-valid', 'graph TD; A-->B'],
        ['broken', 'this is not a mermaid diagram'],
        ['z-valid', 'graph TD; C-->D']
      ];
      const files = sources.map(([name, text]) => {
        const entryPath = path.join(workDir, `${name}.mmd`);
        fs.writeFileSync(entryPath, text);
        return { name, path: entryPath };
      });
      const generated = sources.map(([name, mermaidSource]) => ({ name: `generated-${name}`, mermaidSource }));

      const { svgPaths, failures } = await session.render([...files, ...generated]);

      assert.deepEqual(
        svgPaths,
        ['a-valid', 'z-valid', 'generated-a-valid', 'generated-z-valid'].map((name) =>
          path.join(workDir, 'out', `${name}.svg`)
        )
      );
      assert.deepEqual(
        failures.map((failure) => failure.name),
        ['broken', 'generated-broken']
      );
      assert.ok(failures.every((failure) => failure.message.length > 0));
    }));

  it('draws a generated flowchart exactly as mermaid-cli draws the same one from a file', () =>
    withSession(async (session, workDir) => {
      const sources = [
        'flowchart TD\n  n0["a#quot;#lt;b#gt;.ts"]\n  n1["__init__()"]\n  n0 --> n1\n  n1 --> n0\n',
        'flowchart TD\n  n0["JsonDeserializationContext.java"]\n  n1["cart +3"]\n  n2["add() to get()"]\n  n0 --> n1\n  n0 --> n2\n'
      ];
      const pairs = sources.map((mermaidSource, index) => {
        const entryPath = path.join(workDir, `file-${index}.mmd`);
        fs.writeFileSync(entryPath, mermaidSource);
        return [
          { name: `file-${index}`, path: entryPath },
          { name: `generated-${index}`, mermaidSource }
        ];
      });

      const { svgPaths } = await session.render(pairs.flat());

      const svgs = svgPaths.map((svgPath) => fs.readFileSync(svgPath, 'utf8'));
      assert.equal(svgs.length, 4);
      assert.equal(svgs[1], svgs[0]);
      assert.equal(svgs[3], svgs[2]);
    }));
});

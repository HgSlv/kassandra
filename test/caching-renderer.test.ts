import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DiagramEntry, DiagramRenderer } from '../src/application';
import { CachingRenderer } from '../src/infrastructure';

/** Renders `<svg>source text</svg>` into its own directory and records which diagrams each call received. */
class CountingRenderer implements DiagramRenderer {
  readonly calls: string[][] = [];

  constructor(private readonly outputDir: string) {}

  render(entries: readonly DiagramEntry[]): Promise<string[]> {
    this.calls.push(entries.map((entry) => entry.name));
    fs.mkdirSync(this.outputDir, { recursive: true });
    return Promise.resolve(
      entries.map((entry) => {
        const outputPath = path.join(this.outputDir, `${entry.name}.svg`);
        fs.writeFileSync(outputPath, `<svg>${fs.readFileSync(entry.path, 'utf8')}</svg>`);
        return outputPath;
      })
    );
  }
}

describe('CachingRenderer', () => {
  let workDir: string;
  let sourceDir: string;
  let outputDir: string;
  let inner: CountingRenderer;
  let renderer: CachingRenderer;
  let entries: DiagramEntry[];

  const writeSource = (name: string, text: string) => fs.writeFileSync(path.join(sourceDir, `${name}.mmd`), text);
  const readOutput = (name: string) => fs.readFileSync(path.join(outputDir, `${name}.svg`), 'utf8');

  beforeEach(() => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kassandra-cache-'));
    sourceDir = path.join(workDir, 'src');
    outputDir = path.join(workDir, 'out');
    fs.mkdirSync(sourceDir);
    entries = ['auth', 'main', 'store'].map((name) => ({ name, path: path.join(sourceDir, `${name}.mmd`) }));
    writeSource('auth', 'graph TD; A-->B');
    writeSource('main', 'graph TD; C-->D');
    writeSource('store', 'graph TD; E-->F');
    inner = new CountingRenderer(path.join(workDir, 'inner'));
    renderer = new CachingRenderer(inner, outputDir);
  });

  afterEach(() => {
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  it('renders every diagram on the first call and returns output paths in entry order', async () => {
    const paths = await renderer.render(entries);

    assert.deepEqual(inner.calls, [['auth', 'main', 'store']]);
    assert.deepEqual(
      paths,
      entries.map((entry) => path.join(outputDir, `${entry.name}.svg`))
    );
    assert.equal(readOutput('main'), '<svg>graph TD; C-->D</svg>');
    assert.deepEqual(renderer.lastRenderStats, { rendered: 3, cached: 0 });
  });

  it('does not call the inner renderer when no source changed, yet still writes every svg', async () => {
    await renderer.render(entries);
    fs.rmSync(outputDir, { recursive: true });

    const paths = await renderer.render(entries);

    assert.equal(inner.calls.length, 1);
    assert.deepEqual(
      paths,
      entries.map((entry) => path.join(outputDir, `${entry.name}.svg`))
    );
    assert.equal(readOutput('auth'), '<svg>graph TD; A-->B</svg>');
    assert.deepEqual(renderer.lastRenderStats, { rendered: 0, cached: 3 });
  });

  it('re-renders only the diagram whose text changed', async () => {
    await renderer.render(entries);
    writeSource('main', 'graph TD; C-->X');

    const paths = await renderer.render(entries);

    assert.deepEqual(inner.calls, [['auth', 'main', 'store'], ['main']]);
    assert.deepEqual(
      paths,
      entries.map((entry) => path.join(outputDir, `${entry.name}.svg`))
    );
    assert.equal(readOutput('main'), '<svg>graph TD; C-->X</svg>');
    assert.equal(readOutput('store'), '<svg>graph TD; E-->F</svg>');
    assert.deepEqual(renderer.lastRenderStats, { rendered: 1, cached: 2 });
  });

  it('serves a reverted text from the cache', async () => {
    await renderer.render(entries);
    writeSource('auth', 'graph TD; A-->Z');
    await renderer.render(entries);
    writeSource('auth', 'graph TD; A-->B');

    await renderer.render(entries);

    assert.equal(inner.calls.length, 2);
    assert.equal(readOutput('auth'), '<svg>graph TD; A-->B</svg>');
  });

  it('caches nothing from a failed render, so the next call retries it', async () => {
    let failNext = true;
    const failingOnce: DiagramRenderer = {
      render: async (requested) => {
        if (failNext) {
          failNext = false;
          throw new Error('parse error');
        }
        return inner.render(requested);
      }
    };
    const retrying = new CachingRenderer(failingOnce, outputDir);
    await assert.rejects(retrying.render(entries), /parse error/);

    await retrying.render(entries);

    assert.deepEqual(inner.calls, [['auth', 'main', 'store']]);
    assert.deepEqual(retrying.lastRenderStats, { rendered: 3, cached: 0 });
  });
});

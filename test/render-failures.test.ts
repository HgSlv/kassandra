import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BuildPresentation, DiagramEntry, DiagramRenderer, PresentationWriter, RenderResult } from '../src/application';
import { CheerioSvgParser, FsDiagramSource, FsLinkManifestSource, SvgPresentationEmitter } from '../src/infrastructure';

const SVG_NS = 'xmlns="http://www.w3.org/2000/svg"';

const participant = (label: string, x: number, y: number): string =>
  `<g><rect x="${x}" y="${y}" width="150" height="65"/><text x="${x + 75}" y="${y + 32}"><tspan>${label}</tspan></text></g>`;

const renders: Record<string, string> = {
  main: `<svg ${SVG_NS} viewBox="0 0 400 100">${participant('Login', 0, 0)}${participant('Pay', 200, 0)}</svg>`,
  login: `<svg ${SVG_NS} viewBox="0 0 200 100">${participant('Session', 0, 0)}</svg>`,
  pay: `<svg ${SVG_NS} viewBox="0 0 200 100">${participant('Card', 0, 0)}</svg>`
};

/** Renders every entry except the ones named in `failing`, which fail with the given message. */
class PartlyFailingRenders implements DiagramRenderer {
  constructor(
    private readonly renderedDir: string,
    private readonly failing: Record<string, string>
  ) {}

  render(entries: readonly DiagramEntry[]): Promise<RenderResult> {
    const rendered = entries.filter((entry) => !(entry.name in this.failing));
    return Promise.resolve({
      svgPaths: rendered.map((entry) => path.join(this.renderedDir, `${entry.name}.svg`)),
      failures: entries
        .filter((entry) => entry.name in this.failing)
        .map((entry) => ({
          name: entry.name,
          message: this.failing[entry.name]
        }))
    });
  }
}

class CapturingWriter implements PresentationWriter {
  svg = '';

  write(_outputPath: string, svg: string): Promise<void> {
    this.svg = svg;
    return Promise.resolve();
  }
}

async function build(failing: Record<string, string>, manifest?: object, rootName = 'main') {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kassandra-failures-'));
  try {
    const inputDir = path.join(workDir, 'diagrams');
    const renderedDir = path.join(workDir, 'rendered');
    fs.mkdirSync(inputDir);
    fs.mkdirSync(renderedDir);
    for (const [name, svg] of Object.entries(renders)) {
      fs.writeFileSync(path.join(inputDir, `${name}.mmd`), 'graph TD\n');
      fs.writeFileSync(path.join(renderedDir, `${name}.svg`), svg);
    }
    if (manifest) {
      fs.writeFileSync(path.join(inputDir, 'kassandra.json'), JSON.stringify(manifest));
    }

    const writer = new CapturingWriter();
    const result = await new BuildPresentation({
      source: new FsDiagramSource(inputDir),
      linkManifest: new FsLinkManifestSource(inputDir),
      renderer: new PartlyFailingRenders(renderedDir, failing),
      parser: new CheerioSvgParser(),
      emitter: new SvgPresentationEmitter(),
      writer
    }).execute({ rootName, outputPath: 'presentation.svg' });
    return { svg: writer.svg, warnings: result.warnings };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

describe('a diagram that fails to render', () => {
  it('is skipped with a warning naming it and quoting the first line of the message', async () => {
    const { svg, warnings } = await build({ login: 'No diagram type detected\nsecond line' });

    assert.deepEqual(warnings, ['diagram "login" could not be rendered and was skipped: No diagram type detected']);
    assert.ok(svg.includes('href="#diagram-pay"'));
    assert.ok(!svg.includes('diagram-login'));
  });

  it('drops manifest links to it, and from it, with a warning instead of failing the build', async () => {
    const { warnings } = await build(
      { login: 'bad' },
      {
        links: [
          { diagram: 'main', node: 'Login', target: 'login' },
          { diagram: 'login', node: 'Session', target: 'pay' },
          { diagram: 'main', node: 'Pay', target: 'pay' }
        ]
      }
    );

    assert.deepEqual(warnings, [
      'diagram "login" could not be rendered and was skipped: bad',
      'kassandra.json links[0] was skipped: diagram "login" could not be rendered',
      'kassandra.json links[1] was skipped: diagram "login" could not be rendered'
    ]);
  });

  it('still reports a manifest node that does not exist in a diagram that did render', async () => {
    await assert.rejects(
      build({ login: 'bad' }, { links: [{ diagram: 'main', node: 'Database', target: 'pay' }] }),
      /node "Database" not found in diagram "main"/
    );
  });

  it('numbers a manifest problem by its place in the file when an earlier link was skipped', async () => {
    await assert.rejects(
      build(
        { login: 'bad' },
        {
          links: [
            { diagram: 'main', node: 'Login', target: 'login' },
            { diagram: 'main', node: 'Database', target: 'pay' }
          ]
        }
      ),
      /^ManifestError: kassandra\.json links\[1\]: node "Database" not found/
    );
  });

  it('fails the build naming the root when the root is the one that failed', async () => {
    await assert.rejects(build({ main: 'Parse error on line 3\nExpecting X' }), {
      message: 'Root diagram "main" could not be rendered: Parse error on line 3'
    });
  });
});

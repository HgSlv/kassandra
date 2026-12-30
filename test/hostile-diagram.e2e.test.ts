import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Browser } from '../src/adapters';
import { DESIGN_VIEWPORT } from '../src/domain';
import { buildFromSources, launchBrowser, openSvg } from './browser/presentation-checks/open-presentation';
import { skipE2e } from './repo';

const HOSTILE_HTML = `<script>alert(1)</script><img src='x' onerror='alert(1)'><a href='javascript:alert(1)'>link</a>`;

const hostileSources = {
  root: `%%{init: {"securityLevel": "loose", "htmlLabels": true}}%%
flowchart TD
    A["before ${HOSTILE_HTML} after"] --> state
    B[click] --> sequence
    click B "javascript:alert(1)"
    click A call alert(1)`,
  state: `stateDiagram-v2
    s1: ${HOSTILE_HTML}
    [*] --> s1
    classDef bad fill:red</style><script>alert(1)</script>
    class s1 bad`,
  sequence: `sequenceDiagram
    participant A as ${HOSTILE_HTML}
    A->>A: ${HOSTILE_HTML}`
};

const inSvg = (content: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">${content}</svg>`;

interface UnsafeSample {
  readonly svg: string;
  readonly finding: string;
}

const unsafeSamples: Record<string, UnsafeSample> = {
  'a script with a namespace prefix': {
    svg: inSvg('<s:script xmlns:s="http://www.w3.org/2000/svg">1</s:script>'),
    finding: '<script>'
  },
  'an HTML frame': {
    svg: inSvg('<foreignObject><iframe xmlns="http://www.w3.org/1999/xhtml"/></foreignObject>'),
    finding: '<iframe>'
  },
  'an event handler': { svg: inSvg('<rect onclick="1"/>'), finding: 'onclick="1"' },
  'a script link broken by a line feed': {
    svg: inSvg('<a xlink:href=" java&#10;script:1"/>'),
    finding: 'xlink:href=" java\nscript:1"'
  },
  'an animated link': {
    svg: inSvg('<a><animate attributeName="href" values="#;javascript:1"/></a>'),
    finding: 'an animated link'
  },
  'malformed XML': { svg: inSvg('<g>'), finding: 'malformed XML' }
};

/** Chrome judges, because a parser shared with Kassandra would share its mistakes. */
async function findUnsafeContent(browser: Browser, svg: string, workDir: string): Promise<string[]> {
  const svgPath = path.join(workDir, 'judged.svg');
  fs.writeFileSync(svgPath, svg);
  const page = await openSvg(browser, svgPath, DESIGN_VIEWPORT);
  try {
    return await page.evaluate(() => {
      const EXECUTABLE_ELEMENT = /^(script|iframe|object|embed)$/i;
      const EVENT_HANDLER_NAME = /^on/i;
      const EXECUTABLE_URL = /^(javascript|data:text\/html)/i;
      const ANIMATED_LINK_OR_HANDLER = /^(on|(xlink:)?href$)/i;
      const withoutWhitespace = (url: string): string => url.replace(/\s/g, ''); // Browsers ignore line feeds in a URL.

      if (document.querySelector('parsererror')) return ['malformed XML'];
      return Array.from(document.querySelectorAll('*')).flatMap((element) => [
        ...(EXECUTABLE_ELEMENT.test(element.localName) ? [`<${element.localName}>`] : []),
        ...(ANIMATED_LINK_OR_HANDLER.test(element.getAttribute('attributeName') ?? '') ? ['an animated link'] : []),
        ...Array.from(element.attributes)
          .filter(
            ({ localName, value }) =>
              EVENT_HANDLER_NAME.test(localName) || EXECUTABLE_URL.test(withoutWhitespace(value))
          )
          .map(({ name, value }) => `${name}="${value}"`)
      ]);
    });
  } finally {
    await page.close();
  }
}

describe('a presentation of hostile diagrams (real headless Chrome)', { skip: skipE2e }, () => {
  let workDir: string;
  let browser: Browser;

  before(async () => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kassandra-hostile-'));
    browser = await launchBrowser();
  });

  after(async () => {
    await browser?.close();
    if (workDir) fs.rmSync(workDir, { recursive: true, force: true });
  });

  it('holds nothing that a browser would run', async () => {
    const { svg, diagrams, warnings } = await buildFromSources(hostileSources, workDir);

    assert.deepEqual(warnings, []);
    assert.deepEqual(diagrams.map(({ name }) => name).sort(), Object.keys(hostileSources).sort());
    assert.deepEqual(await findUnsafeContent(browser, svg, workDir), []);
  });

  for (const [description, { svg, finding }] of Object.entries(unsafeSamples)) {
    it(`is judged by a check that reports ${description}`, async () => {
      assert.deepEqual(await findUnsafeContent(browser, svg, workDir), [finding]);
    });
  }
});

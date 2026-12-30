import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as cheerio from 'cheerio';
import { isTag } from 'domhandler';
import { buildFromSources } from './browser/presentation-checks/open-presentation';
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

const EXECUTABLE_ELEMENT = /^(script|iframe|object|embed)$/i;
const EVENT_HANDLER_NAME = /^on/i;
const EXECUTABLE_URL = /^\s*(javascript|data:text\/html)/i;

function findExecutableContent(svg: string): string[] {
  const $ = cheerio.load(svg, { xmlMode: true });
  const elements = $('*').toArray().filter(isTag);
  return elements.flatMap((element) => [
    ...(EXECUTABLE_ELEMENT.test(element.name) ? [`<${element.name}>`] : []),
    ...Object.entries(element.attribs)
      .filter(([name, value]) => EVENT_HANDLER_NAME.test(name) || EXECUTABLE_URL.test(value))
      .map(([name, value]) => `${name}="${value}"`)
  ]);
}

describe('a presentation of hostile diagrams (real headless Chrome)', () => {
  it('holds nothing that a browser would run', { skip: skipE2e }, async () => {
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kassandra-hostile-'));
    try {
      const { svg, diagrams, warnings } = await buildFromSources(hostileSources, workDir);

      assert.deepEqual(warnings, []);
      assert.deepEqual(diagrams.map(({ name }) => name).sort(), Object.keys(hostileSources).sort());
      assert.deepEqual(findExecutableContent(svg), []);
    } finally {
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { LaunchOptions } from 'puppeteer';
import { startDevServer } from '../src/interface/dev/dev-server';

const repoRoot = path.resolve(process.cwd());
const runE2e = process.env.KASSANDRA_E2E === '1';
const EVENT_TIMEOUT_MS = 30_000;

interface ServerSentEvent {
  readonly name: string;
  readonly data: string;
}

/** Minimal SSE client: collects events and lets the test wait for the next one with a given name. */
class EventStream {
  private readonly events: ServerSentEvent[] = [];
  private readonly waiters: Array<() => void> = [];
  private buffer = '';

  private constructor(private readonly request: http.ClientRequest) {}

  static open(url: string): Promise<EventStream> {
    return new Promise((resolve, reject) => {
      const request = http.get(url, (response) => {
        const stream = new EventStream(request);
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => stream.receive(chunk));
        resolve(stream);
      });
      request.on('error', reject);
    });
  }

  async next(name: string): Promise<ServerSentEvent> {
    const deadline = Date.now() + EVENT_TIMEOUT_MS;
    for (;;) {
      const index = this.events.findIndex((event) => event.name === name);
      if (index !== -1) {
        return this.events.splice(0, index + 1)[index];
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new Error(`no "${name}" event within ${EVENT_TIMEOUT_MS} ms`);
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, remaining);
        this.waiters.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }

  close(): void {
    this.request.destroy();
  }

  private receive(chunk: string): void {
    this.buffer += chunk;
    let end: number;
    while ((end = this.buffer.indexOf('\n\n')) !== -1) {
      const block = this.buffer.slice(0, end);
      this.buffer = this.buffer.slice(end + 2);
      const fields = new Map(
        block.split('\n').map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1).trim()])
      );
      if (fields.has('event')) {
        this.events.push({ name: fields.get('event') ?? '', data: fields.get('data') ?? '' });
      }
    }
    this.waiters.splice(0).forEach((wake) => wake());
  }
}

const chromeChildPids = (): string[] => {
  try {
    const children = execFileSync('pgrep', ['-P', String(process.pid), '-f', 'chrome'], { encoding: 'utf8' });
    return children.split('\n').filter(Boolean);
  } catch {
    return [];
  }
};

describe('dev server end to end (real headless Chrome)', () => {
  it(
    'serves, live-rebuilds changed diagrams and reports errors',
    { skip: !runE2e && 'set KASSANDRA_E2E=1 to run' },
    async () => {
      const puppeteerConfig = JSON.parse(
        fs.readFileSync(path.join(repoRoot, 'puppeteer-config.json'), 'utf8')
      ) as LaunchOptions;
      const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kassandra-dev-e2e-'));
      const inputDir = path.join(workDir, 'diagrams');
      fs.cpSync(path.join(repoRoot, 'test-diagrams'), inputDir, { recursive: true });
      const logLines: string[] = [];
      const errorLines: string[] = [];

      assert.deepEqual(chromeChildPids(), [], 'no browser before the dev server starts');
      const server = await startDevServer({
        inputDir,
        rootName: 'main',
        port: 0,
        puppeteerConfig,
        log: (line) => logLines.push(line),
        logError: (line) => errorLines.push(line)
      });
      let events: EventStream | undefined;
      try {
        assert.ok(server.port > 0);
        assert.equal(chromeChildPids().length, 1, 'one warm browser while serving');
        assert.match(logLines[0], /^built in \d+ ms \(2 rendered, 0 cached\)$/);
        const baseUrl = `http://localhost:${server.port}`;

        const page = await fetch(`${baseUrl}/`);
        assert.equal(page.status, 200);
        assert.match(await page.text(), /EventSource/);

        const first = await fetch(`${baseUrl}/presentation.svg`);
        assert.equal(first.status, 200);
        assert.equal(first.headers.get('content-type'), 'image/svg+xml');
        const firstSvg = await first.text();
        assert.match(firstSvg, /<svg/);
        assert.doesNotMatch(firstSvg, /<script/);
        assert.equal((await fetch(`${baseUrl}/missing`)).status, 404);

        events = await EventStream.open(`${baseUrl}/events`);

        fs.writeFileSync(path.join(inputDir, 'auth.mmd'), 'graph TD\n    X[Token] --> Y[Session]\n');
        const built = JSON.parse((await events.next('built')).data) as { build: number };
        assert.ok(built.build > 1, `build number ${built.build} increased`);
        assert.match(logLines.at(-1) ?? '', /^rebuilt in \d+ ms \(1 rendered, 1 cached\)$/);
        const rebuiltSvg = await (await fetch(`${baseUrl}/presentation.svg?v=${built.build}`)).text();
        assert.notEqual(rebuiltSvg, firstSvg);
        assert.match(rebuiltSvg, /Session/);

        fs.writeFileSync(path.join(inputDir, 'auth.mmd'), 'graph TD\n    X[Token --> \n');
        const skipped = JSON.parse((await events.next('built')).data) as { build: number };
        assert.match(logLines.at(-1) ?? '', /^Warning: diagram "auth" could not be rendered and was skipped: \S/);
        const skippedSvg = await (await fetch(`${baseUrl}/presentation.svg?v=${skipped.build}`)).text();
        assert.doesNotMatch(skippedSvg, /Session/);

        const mainText = fs.readFileSync(path.join(inputDir, 'main.mmd'), 'utf8');
        fs.writeFileSync(path.join(inputDir, 'main.mmd'), 'graph TD\n    X[Token --> \n');
        const failed = JSON.parse((await events.next('error')).data) as { message: string };
        assert.match(failed.message, /^Root diagram "main" could not be rendered: \S/);
        assert.match(errorLines.at(-1) ?? '', /^build failed: /);
        const afterError = await fetch(`${baseUrl}/presentation.svg`);
        assert.equal(afterError.status, 200);
        assert.equal(await afterError.text(), skippedSvg);

        fs.writeFileSync(path.join(inputDir, 'main.mmd'), mainText);
        await events.next('built');
        fs.writeFileSync(path.join(inputDir, 'auth.mmd'), 'graph TD\n    X[Token] --> Y[Session]\n');
        await events.next('built');
        const manifestPath = path.join(inputDir, 'kassandra.json');
        const manifest = fs.readFileSync(manifestPath, 'utf8');
        const writeManifestLink = (node: string, target: string) =>
          fs.writeFileSync(manifestPath, JSON.stringify({ links: [{ diagram: 'main', node, target }] }));
        writeManifestLink('Client', 'authh');
        const manifestFailed = JSON.parse((await events.next('error')).data) as { message: string };
        assert.match(
          manifestFailed.message,
          /^kassandra\.json links\[0\]: target "authh" is not a diagram \(diagrams: auth, main\)$/
        );
        assert.match(errorLines.at(-1) ?? '', /^build failed: kassandra\.json links\[0\]: target "authh"/);

        writeManifestLink('Client', 'auth');
        await events.next('built');
        assert.equal(
          logLines.at(-1),
          'Warning: diagram "auth" is linked from 2 nodes (main/Client, main/auth); zooming goes to the first placement'
        );

        fs.writeFileSync(manifestPath, manifest);
        await events.next('built');
        fs.writeFileSync(path.join(inputDir, 'orphan.mmd'), 'graph TD\n    O[Orphan]\n');
        await events.next('built');
        assert.equal(
          logLines.at(-1),
          'Warning: 1 diagram is not linked from "main"; it is reachable from a generated overview'
        );
        assert.match(logLines.at(-2) ?? '', /^rebuilt in \d+ ms \(2 rendered, 2 cached\)$/);
      } finally {
        events?.close();
        await server.close();
        fs.rmSync(workDir, { recursive: true, force: true });
      }
      assert.deepEqual(chromeChildPids(), [], 'browser closed with the dev server');
    }
  );
});

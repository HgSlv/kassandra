import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { LaunchOptions } from 'puppeteer';
import { BuildPresentation, PresentationWriter } from '../src/application';
import { PresentationPlan, toDiagramTargetId } from '../src/domain';
import {
  CheerioParsedDiagrams,
  CheerioSvgParser,
  FsDiagramSource,
  FsLinkManifestSource,
  MermaidRenderer,
  SvgPresentationEmitter
} from '../src/infrastructure';

const repoRoot = path.resolve(process.cwd());
const runE2e = process.env.KASSANDRA_E2E === '1';

class PlanRecordingEmitter extends SvgPresentationEmitter {
  plan: PresentationPlan | undefined;

  emit(parsed: CheerioParsedDiagrams, plan: PresentationPlan): string {
    this.plan = plan;
    return super.emit(parsed, plan);
  }
}

const noWriter: PresentationWriter = { write: () => Promise.resolve() };

describe('generated overview end to end (real headless Chrome)', () => {
  it(
    'links diagrams with long names and with ampersands, quotes and brackets in their names',
    { skip: !runE2e && 'set KASSANDRA_E2E=1 to run' },
    async () => {
      const puppeteerConfig = JSON.parse(
        fs.readFileSync(path.join(repoRoot, 'puppeteer-config.json'), 'utf8')
      ) as LaunchOptions;
      const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kassandra-overview-e2e-'));
      try {
        const inputDir = path.join(workDir, 'diagrams');
        fs.mkdirSync(inputDir);
        const names = [
          'main',
          'Order fulfilment pipeline with retries, dead letters and the audit trail',
          'Tom & "Jerry" <v2> #1'
        ];
        for (const name of names) {
          fs.writeFileSync(path.join(inputDir, `${name}.mmd`), 'graph TD\n    A[Start] --> B[End]\n');
        }

        const emitter = new PlanRecordingEmitter();
        const { warnings } = await new BuildPresentation({
          source: new FsDiagramSource(inputDir),
          linkManifest: new FsLinkManifestSource(inputDir),
          renderer: new MermaidRenderer(path.join(workDir, 'rendered'), { puppeteerConfig }),
          parser: new CheerioSvgParser(),
          emitter,
          writer: noWriter
        }).execute({ rootName: 'main', outputPath: 'unused.svg' });

        assert.deepEqual(warnings, [
          '2 diagrams are not linked from "main"; they are reachable from a generated overview'
        ]);
        assert.deepEqual(
          emitter.plan?.cameraRules.map((rule) => rule.targetId).sort(),
          names.map(toDiagramTargetId).sort()
        );
        const overviewLinks = emitter.plan?.links.filter((link) => link.parentName === emitter.plan?.rootName);
        assert.deepEqual(overviewLinks?.map((link) => link.childName).sort(), [...names].sort());
      } finally {
        fs.rmSync(workDir, { recursive: true, force: true });
      }
    }
  );
});

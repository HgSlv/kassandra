import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { toDiagramTargetId } from '../src/domain';
import { MermaidSession } from '../src/infrastructure';
import { recordBuild } from './record-build';
import { repoPuppeteerConfig } from './repo';

const runE2e = process.env.KASSANDRA_E2E === '1';

describe('generated overview end to end (real headless Chrome)', () => {
  it(
    'links diagrams with long names and with ampersands, quotes and brackets in their names',
    { skip: !runE2e && 'set KASSANDRA_E2E=1 to run' },
    async () => {
      const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kassandra-overview-e2e-'));
      const session = await MermaidSession.open(path.join(workDir, 'rendered'), {
        puppeteerConfig: await repoPuppeteerConfig()
      });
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

        const { plan, warnings } = await recordBuild(inputDir, 'main', session);

        assert.deepEqual(warnings, [
          '2 diagrams are not linked from "main"; they are reachable from a generated overview'
        ]);
        assert.deepEqual(plan.cameraRules.map((rule) => rule.targetId).sort(), names.map(toDiagramTargetId).sort());
        const overviewLinks = plan.links.filter((link) => link.parentName === plan.rootName);
        assert.deepEqual(overviewLinks.map((link) => link.childName).sort(), [...names].sort());
      } finally {
        await session.close();
        fs.rmSync(workDir, { recursive: true, force: true });
      }
    }
  );
});

import assert from 'node:assert/strict';
import { BuildPresentation, DiagramRenderer } from '../src/application';
import { Diagram, PresentationPlan } from '../src/domain';
import {
  CheerioParsedDiagrams,
  CheerioSvgParser,
  FsDiagramSource,
  FsLinkManifestSource,
  SvgPresentationEmitter
} from '../src/infrastructure';

class PlanRecordingEmitter extends SvgPresentationEmitter {
  plan: PresentationPlan | undefined;
  diagrams: readonly Diagram[] = [];

  emit(parsed: CheerioParsedDiagrams, plan: PresentationPlan): string {
    this.plan = plan;
    this.diagrams = parsed.diagrams;
    return super.emit(parsed, plan);
  }
}

export interface RecordedBuild {
  readonly svg: string;
  readonly plan: PresentationPlan;
  readonly diagrams: readonly Diagram[];
  readonly warnings: readonly string[];
}

/** Builds the diagrams of `inputDir` as the CLI does, but with `renderer` and keeping the result in memory. */
export async function recordBuild(
  inputDir: string,
  rootName: string,
  renderer: DiagramRenderer
): Promise<RecordedBuild> {
  const emitter = new PlanRecordingEmitter();
  let writtenSvg: string | undefined;
  const { warnings } = await new BuildPresentation({
    source: new FsDiagramSource(inputDir),
    linkManifest: new FsLinkManifestSource(inputDir),
    renderer,
    parser: new CheerioSvgParser(),
    emitter,
    writer: {
      write: (_outputPath, svg) => {
        writtenSvg = svg;
        return Promise.resolve();
      }
    }
  }).execute({ rootName, outputPath: 'presentation.svg' });
  assert.ok(emitter.plan && writtenSvg !== undefined, 'nothing was written');
  return { svg: writtenSvg, plan: emitter.plan, diagrams: emitter.diagrams, warnings };
}

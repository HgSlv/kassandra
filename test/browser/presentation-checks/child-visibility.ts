import { setTimeout as sleep } from 'node:timers/promises';
import type { Page } from 'puppeteer' with { 'resolution-mode': 'import' };
import { FRAME_SHAPE_SELECTOR } from '../../../src/adapters';
import { CAMERA_SETTLE_MS } from './camera-framing';
import { Failure } from './failure';

/** Of the first node linking to `targetId` in the active diagram itself, not in its nested children. */
export async function linkNodeCentre(
  page: Page,
  activeId: string | null,
  targetId: string
): Promise<{ x: number; y: number } | null> {
  return page.evaluate(
    (instanceId, linkedId, frameShapeSelector) => {
      const instance = instanceId ? document.getElementById(instanceId) : document.querySelector('#camera > svg');
      const anchor = Array.from(document.querySelectorAll(`a[href="#${linkedId}"]`)).find(
        (candidate) => candidate.closest('g.child-diagram, svg') === instance
      );
      const rect = anchor?.querySelector(frameShapeSelector)?.getBoundingClientRect();
      return rect ? { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 } : null;
    },
    activeId,
    targetId,
    FRAME_SHAPE_SELECTOR
  );
}

export async function resetButtonCentre(page: Page): Promise<{ x: number; y: number } | null> {
  return page.evaluate(() => {
    const rect = document.querySelector('#master-svg > a[href="#"] rect')?.getBoundingClientRect();
    return rect ? { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 } : null;
  });
}

/** A repeated copy of the target counts as hidden: `:target` matches only the first. */
export async function evaluateWrapperVisibility(page: Page, targetId: string | null): Promise<Failure[]> {
  const states = await page.evaluate((elementId) => {
    const target = elementId ? document.getElementById(elementId) : null;
    return Array.from(document.querySelectorAll('g.child-diagram')).map((wrapper) => ({
      name: `${wrapper.parentElement?.id ?? ''} > ${wrapper.id}`,
      opacity: parseFloat(getComputedStyle(wrapper).opacity),
      holdsTarget: target !== null && wrapper.contains(target)
    }));
  }, targetId);
  if (states.length === 0) return [{ check: 'shown', detail: 'no nested child wrappers' }];
  return states
    .filter((state) => state.opacity !== (state.holdsTarget ? 1 : 0))
    .map((state) => ({
      check: 'opacity' as const,
      detail: `${state.name} has opacity ${state.opacity}, expected ${state.holdsTarget ? '1 (holds the target)' : '0 (hidden until targeted)'}`
    }));
}

export interface PointerProbe {
  readonly outermostHiddenId: string;
  readonly kind: 'backdrop' | 'anchor' | 'node';
  readonly x: number;
  readonly y: number;
  readonly hitHiddenId: string | null;
  readonly hitHref: string | null;
}

/** Probes the centres of the backdrop, links and nodes of every outermost hidden child. */
export async function pointerProbes(page: Page): Promise<PointerProbe[]> {
  return page.evaluate(() => {
    const isHidden = (element: Element): boolean =>
      element.matches('g.child-diagram') && !element.matches(':target, :has(:target)');
    const hiddenHolder = (element: Element): Element | null => {
      let holder: Element | null = null;
      for (let current: Element | null = element; current; current = current.parentElement) {
        if (isHidden(current)) holder = current;
      }
      return holder;
    };
    const outermost = Array.from(document.querySelectorAll('g.child-diagram')).filter(
      (wrapper) => isHidden(wrapper) && (!wrapper.parentElement || hiddenHolder(wrapper.parentElement) === null)
    );
    const probes: PointerProbe[] = [];
    for (const wrapper of outermost) {
      const points: { kind: PointerProbe['kind']; rect: DOMRect | undefined }[] = [
        {
          kind: 'backdrop',
          rect: wrapper.querySelector(':scope > rect.child-diagram-backdrop')?.getBoundingClientRect()
        },
        ...Array.from(wrapper.querySelectorAll('a')).map((anchor) => ({
          kind: 'anchor' as const,
          rect: anchor.querySelector('rect, path, polygon, circle, ellipse')?.getBoundingClientRect()
        })),
        ...Array.from(wrapper.querySelectorAll('.node')).map((node) => ({
          kind: 'node' as const,
          rect: node.getBoundingClientRect()
        }))
      ];
      for (const { kind, rect } of points) {
        if (!rect || rect.width === 0 || rect.height === 0) continue;
        const x = rect.x + rect.width / 2;
        const y = rect.y + rect.height / 2;
        if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) continue;
        const hit = document.elementFromPoint(x, y);
        probes.push({
          outermostHiddenId: wrapper.id,
          kind,
          x,
          y,
          hitHiddenId: hit ? (hiddenHolder(hit)?.id ?? null) : null,
          hitHref: hit?.closest('a')?.getAttribute('href') ?? null
        });
      }
    }
    return probes;
  });
}

/** A click on a hidden child must reach the node it is nested in. */
export function evaluatePointerProbes(probes: readonly PointerProbe[]): Failure[] {
  const failures: Failure[] = [];
  for (const probe of probes) {
    const location = `${probe.kind} of hidden ${probe.outermostHiddenId} at ${probe.x.toFixed(1)},${probe.y.toFixed(1)}`;
    if (probe.hitHiddenId) {
      failures.push({
        check: 'pointer',
        detail: `${location} hits an element of hidden ${probe.hitHiddenId} (link ${probe.hitHref})`
      });
    }
    if (probe.kind === 'backdrop' && probe.hitHref !== `#${probe.outermostHiddenId}`) {
      failures.push({
        check: 'pointer',
        detail: `${location} hits link ${probe.hitHref}, not the parent node's #${probe.outermostHiddenId}`
      });
    }
  }
  return failures;
}

export interface RevealSample {
  readonly msSinceClick: number;
  readonly cameraOpacity: number;
  readonly targetOpacity: number;
  /** Of the wrappers enclosing the target, innermost first. */
  readonly ancestorOpacities: readonly number[];
}

const SAMPLE_STEP_MS = 50;

const SAMPLE_SPAN_MS = 1600;

/** Samples on an in-page timer, so they do not wait on the test's round trips. */
export async function clickAndSample(
  page: Page,
  point: { x: number; y: number },
  targetId: string
): Promise<RevealSample[]> {
  await page.evaluate(
    (elementId, stepMs, spanMs) => {
      const store = window as unknown as { revealSamples: RevealSample[] };
      store.revealSamples = [];
      document.addEventListener(
        'click',
        () => {
          const clickedAt = performance.now();
          const opacityOf = (element: Element | null) =>
            element ? parseFloat(getComputedStyle(element).opacity) : NaN;
          const sample = () => {
            const target = document.getElementById(elementId);
            const ancestorOpacities: number[] = [];
            for (let current = target?.parentElement ?? null; current; current = current.parentElement) {
              if (current.matches('g.child-diagram')) ancestorOpacities.push(opacityOf(current));
            }
            store.revealSamples.push({
              msSinceClick: performance.now() - clickedAt,
              cameraOpacity: opacityOf(document.getElementById('camera')),
              targetOpacity: opacityOf(target),
              ancestorOpacities
            });
          };
          sample();
          const timer = setInterval(() => {
            sample();
            if (performance.now() - clickedAt >= spanMs) clearInterval(timer);
          }, stepMs);
        },
        { once: true, capture: true }
      );
    },
    targetId,
    SAMPLE_STEP_MS,
    SAMPLE_SPAN_MS
  );
  await page.mouse.click(point.x, point.y);
  await sleep(SAMPLE_SPAN_MS + 4 * SAMPLE_STEP_MS);
  return page.evaluate(() => (window as unknown as { revealSamples: RevealSample[] }).revealSamples);
}

export function sampleAt(samples: readonly RevealSample[], msSinceClick: number): RevealSample | undefined {
  return samples.reduce<RevealSample | undefined>(
    (closest, sample) =>
      !closest || Math.abs(sample.msSinceClick - msSinceClick) < Math.abs(closest.msSinceClick - msSinceClick)
        ? sample
        : closest,
    undefined
  );
}

/** Below this the node's own label still shows through. */
const EARLY_REVEAL_LIMIT = 0.3;
const EARLY_REVEAL_MS = 100;

export function evaluateReveal(samples: readonly RevealSample[]): Failure[] {
  if (samples.length === 0) return [{ check: 'reveal', detail: 'no samples (the click event did not fire)' }];
  const failures: Failure[] = [];
  const translucentCamera = samples.filter((sample) => sample.cameraOpacity !== 1);
  if (translucentCamera.length > 0) {
    failures.push({
      check: 'opacity',
      detail: `#camera opacity ${translucentCamera[0].cameraOpacity} at ${translucentCamera[0].msSinceClick.toFixed(0)} ms`
    });
  }
  const early = sampleAt(samples, EARLY_REVEAL_MS);
  if (!early) throw new Error(`No reveal sample near ${EARLY_REVEAL_MS} ms`);
  if (!(early.targetOpacity < EARLY_REVEAL_LIMIT)) {
    failures.push({
      check: 'reveal',
      detail: `target opacity ${early.targetOpacity} at ${early.msSinceClick.toFixed(0)} ms (limit ${EARLY_REVEAL_LIMIT})`
    });
  }
  for (let index = 1; index < samples.length; index++) {
    if (samples[index].targetOpacity < samples[index - 1].targetOpacity) {
      failures.push({
        check: 'reveal',
        detail: `target opacity falls from ${samples[index - 1].targetOpacity} to ${samples[index].targetOpacity} at ${samples[index].msSinceClick.toFixed(0)} ms`
      });
      break;
    }
  }
  const settled = samples.find((sample) => sample.msSinceClick >= CAMERA_SETTLE_MS);
  if (!settled) {
    failures.push({ check: 'reveal', detail: `no sample from ${CAMERA_SETTLE_MS} ms on` });
  } else if (settled.targetOpacity !== 1 || settled.ancestorOpacities.some((opacity) => opacity !== 1)) {
    failures.push({
      check: 'reveal',
      detail: `at ${settled.msSinceClick.toFixed(0)} ms target opacity ${settled.targetOpacity}, enclosing wrappers ${settled.ancestorOpacities.join(', ') || 'none'}`
    });
  }
  return failures;
}

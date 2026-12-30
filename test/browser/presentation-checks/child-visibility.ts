import type { Page } from 'puppeteer';
import { CAMERA_SETTLE_MS } from './camera-framing';
import { Failure } from './failure';

export async function countFullscreenDiagrams(page: Page): Promise<number> {
  return page.evaluate(() => document.querySelectorAll('.fullscreen-diagram').length);
}

/**
 * Screen centre of the drawn shape of the first node of the active diagram linking to `targetId`:
 * the root diagram when `activeId` is null, else the first element with id `activeId` (the
 * instance `:target` matches). Nodes of nested children of the active diagram do not count.
 */
export async function linkNodeCentre(
  page: Page,
  activeId: string | null,
  targetId: string
): Promise<{ x: number; y: number } | null> {
  return page.evaluate(
    (active, id) => {
      const instance = active ? document.getElementById(active) : document.querySelector('#camera > svg');
      const anchor = Array.from(document.querySelectorAll(`a[href="#${id}"]`)).find(
        (candidate) => candidate.closest('g.child-diagram, svg') === instance
      );
      const rect = anchor?.querySelector('.label-container, .basic, rect, circle, polygon')?.getBoundingClientRect();
      return rect ? { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 } : null;
    },
    activeId,
    targetId
  );
}

export async function resetButtonCentre(page: Page): Promise<{ x: number; y: number } | null> {
  return page.evaluate(() => {
    const rect = document.querySelector('#master-svg > a[href="#"] rect')?.getBoundingClientRect();
    return rect ? { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 } : null;
  });
}

/**
 * Child visibility at rest: the target wrapper (the first element with id `targetId`, which
 * `:target` matches) and every wrapper enclosing it are opaque, every other wrapper (a repeated
 * copy of the target too) is transparent. `targetId` null: every wrapper is transparent.
 */
export async function evaluateWrapperVisibility(page: Page, targetId: string | null): Promise<Failure[]> {
  const states = await page.evaluate((id) => {
    const target = id ? document.getElementById(id) : null;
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
  /** The outermost hidden wrapper the probe lies in. */
  readonly wrapperId: string;
  readonly kind: 'backdrop' | 'anchor' | 'node';
  readonly x: number;
  readonly y: number;
  /** Id of the hidden wrapper holding the element hit there, or null. */
  readonly hitInHidden: string | null;
  /** `href` of the anchor holding the element hit there, or null. */
  readonly hitHref: string | null;
}

/**
 * Hit tests (`elementFromPoint`) at points of every outermost hidden wrapper (not the target and
 * not holding it, with no such wrapper above it) that lie in the window: its backdrop's centre and
 * the centres of the client rects of every anchor's first shape and every `.node` inside it at
 * any depth.
 */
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
          wrapperId: wrapper.id,
          kind,
          x,
          y,
          hitInHidden: hit ? (hiddenHolder(hit)?.id ?? null) : null,
          hitHref: hit?.closest('a')?.getAttribute('href') ?? null
        });
      }
    }
    return probes;
  });
}

/**
 * Hidden children are inert: no probe hits an element inside a hidden wrapper, and the probe at a
 * hidden wrapper's backdrop centre hits the parent node's anchor linking to it.
 */
export function evaluatePointerProbes(probes: readonly PointerProbe[]): Failure[] {
  const failures: Failure[] = [];
  for (const probe of probes) {
    const where = `${probe.kind} of hidden ${probe.wrapperId} at ${probe.x.toFixed(1)},${probe.y.toFixed(1)}`;
    if (probe.hitInHidden) {
      failures.push({
        check: 'pointer',
        detail: `${where} hits an element of hidden ${probe.hitInHidden} (link ${probe.hitHref})`
      });
    }
    if (probe.kind === 'backdrop' && probe.hitHref !== `#${probe.wrapperId}`) {
      failures.push({
        check: 'pointer',
        detail: `${where} hits link ${probe.hitHref}, not the parent node's #${probe.wrapperId}`
      });
    }
  }
  return failures;
}

export interface RevealSample {
  readonly msSinceClick: number;
  readonly camera: number;
  /** Computed opacity of the first element with the target id. */
  readonly target: number;
  /** Computed opacities of the wrappers enclosing it, innermost first. */
  readonly ancestors: readonly number[];
}

export const SAMPLE_STEP_MS = 50;

export const SAMPLE_SPAN_MS = 1600;

/**
 * Clicks at `point` with the real mouse and samples, every SAMPLE_STEP_MS for SAMPLE_SPAN_MS from
 * the page's click event, the camera's and the target wrapper's computed opacities (an in-page
 * timer, so the samples do not wait on the test's round trips).
 */
export async function clickAndSample(
  page: Page,
  point: { x: number; y: number },
  targetId: string
): Promise<RevealSample[]> {
  await page.evaluate(
    (id, step, span) => {
      const store = window as unknown as { revealSamples: RevealSample[] };
      store.revealSamples = [];
      document.addEventListener(
        'click',
        () => {
          const clickedAt = performance.now();
          const opacityOf = (element: Element | null) =>
            element ? parseFloat(getComputedStyle(element).opacity) : NaN;
          const sample = () => {
            const target = document.getElementById(id);
            const ancestors: number[] = [];
            for (let current = target?.parentElement ?? null; current; current = current.parentElement) {
              if (current.matches('g.child-diagram')) ancestors.push(opacityOf(current));
            }
            store.revealSamples.push({
              msSinceClick: performance.now() - clickedAt,
              camera: opacityOf(document.getElementById('camera')),
              target: opacityOf(target),
              ancestors
            });
          };
          sample();
          const timer = setInterval(() => {
            sample();
            if (performance.now() - clickedAt >= span) clearInterval(timer);
          }, step);
        },
        { once: true, capture: true }
      );
    },
    targetId,
    SAMPLE_STEP_MS,
    SAMPLE_SPAN_MS
  );
  await page.mouse.click(point.x, point.y);
  await new Promise((resolve) => setTimeout(resolve, SAMPLE_SPAN_MS + 4 * SAMPLE_STEP_MS));
  return page.evaluate(() => (window as unknown as { revealSamples: RevealSample[] }).revealSamples);
}

/** The sample taken closest to `ms` after the click. */
export function sampleAt(samples: readonly RevealSample[], ms: number): RevealSample | undefined {
  return samples.reduce<RevealSample | undefined>(
    (best, sample) => (!best || Math.abs(sample.msSinceClick - ms) < Math.abs(best.msSinceClick - ms) ? sample : best),
    undefined
  );
}

/** The target wrapper must still be this transparent 100 ms after the click: its label is still showing. */
export const EARLY_REVEAL_LIMIT = 0.3;

/**
 * Reveal timing: the camera stays opaque throughout; the target wrapper is below
 * EARLY_REVEAL_LIMIT at the sample closest to 100 ms, never fades back, and it and every wrapper
 * enclosing it are opaque at the first sample from CAMERA_SETTLE_MS on.
 */
export function evaluateReveal(samples: readonly RevealSample[]): Failure[] {
  if (samples.length === 0) return [{ check: 'reveal', detail: 'no samples (the click event did not fire)' }];
  const failures: Failure[] = [];
  const translucentCamera = samples.filter((sample) => sample.camera !== 1);
  if (translucentCamera.length > 0) {
    failures.push({
      check: 'opacity',
      detail: `#camera opacity ${translucentCamera[0].camera} at ${translucentCamera[0].msSinceClick.toFixed(0)} ms`
    });
  }
  const early = sampleAt(samples, 100);
  if (!early) throw new Error('No reveal sample near 100 ms');
  if (!(early.target < EARLY_REVEAL_LIMIT)) {
    failures.push({
      check: 'reveal',
      detail: `target opacity ${early.target} at ${early.msSinceClick.toFixed(0)} ms (limit ${EARLY_REVEAL_LIMIT})`
    });
  }
  for (let index = 1; index < samples.length; index++) {
    if (samples[index].target < samples[index - 1].target) {
      failures.push({
        check: 'reveal',
        detail: `target opacity falls from ${samples[index - 1].target} to ${samples[index].target} at ${samples[index].msSinceClick.toFixed(0)} ms`
      });
      break;
    }
  }
  const settled = samples.find((sample) => sample.msSinceClick >= CAMERA_SETTLE_MS);
  if (!settled) {
    failures.push({ check: 'reveal', detail: `no sample from ${CAMERA_SETTLE_MS} ms on` });
  } else if (settled.target !== 1 || settled.ancestors.some((opacity) => opacity !== 1)) {
    failures.push({
      check: 'reveal',
      detail: `at ${settled.msSinceClick.toFixed(0)} ms target opacity ${settled.target}, enclosing wrappers ${settled.ancestors.join(', ') || 'none'}`
    });
  }
  return failures;
}

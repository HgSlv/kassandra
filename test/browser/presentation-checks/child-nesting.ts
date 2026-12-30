import type { Page } from 'puppeteer';
import { Bounds } from '../../../src/domain';
import { Failure } from './failure';
import { CompiledPresentation } from './open-presentation';
import { Box, boxText, overhang } from './screen-box';

/** Screen pixels a nested child's frame may exceed its node frame by. */
export const NESTING_TOLERANCE_PX = 1;

/**
 * Node frames of every link, in the parent diagram's coordinates, keyed by
 * `<parent target id> <child target id>` in node order: the order of the parent's anchors to that
 * child and of the wrappers the emitter appends for them.
 */
export function linkNodeFrames(compiled: CompiledPresentation): Record<string, Bounds[]> {
  const byName = new Map(compiled.diagrams.map((diagram) => [diagram.name, diagram]));
  const frames: Record<string, Bounds[]> = {};
  for (const link of compiled.plan.links) {
    const parent = byName.get(link.parentName);
    const child = byName.get(link.childName);
    if (!parent || !child) throw new Error(`Link ${link.parentName} -> ${link.childName} names an uncompiled diagram`);
    const { frame, translate } = parent.nodes[link.nodeIndex];
    const key = `${parent.targetId} ${child.targetId}`;
    (frames[key] ??= []).push({
      x: translate.x + frame.x,
      y: translate.y + frame.y,
      width: frame.width,
      height: frame.height
    });
  }
  return frames;
}

export interface NestedChild {
  readonly id: string;
  readonly parentId: string;
  readonly opacity: string;
  /** The child's own frame on screen: its backdrop rect (its viewBox) mapped through the wrapper's screen CTM. */
  readonly frame: Box;
  /** The node frame it is fitted into, mapped through the parent diagram's screen CTM. */
  readonly nodeFrame: Box | null;
  /** Client rect of the drawn node shape (first `.label-container, .basic, rect, circle, polygon` of its anchor). */
  readonly drawnNode: Box | null;
}

/**
 * Every nested child wrapper in the document. The k-th wrapper with a given id directly inside
 * a parent diagram belongs to the k-th node of that parent linking to it (`linkNodeFrames`).
 */
export async function nestedChildren(page: Page, nodeFrames: Record<string, Bounds[]>): Promise<NestedChild[]> {
  return page.evaluate((framesByLink) => {
    const mapped = (matrix: DOMMatrix, local: { x: number; y: number; width: number; height: number }) => {
      const topLeft = new DOMPoint(local.x, local.y).matrixTransform(matrix);
      const bottomRight = new DOMPoint(local.x + local.width, local.y + local.height).matrixTransform(matrix);
      return { x: topLeft.x, y: topLeft.y, width: bottomRight.x - topLeft.x, height: bottomRight.y - topLeft.y };
    };
    return Array.from(document.querySelectorAll<SVGGElement>('g.child-diagram')).map((wrapper) => {
      const parent = wrapper.parentElement as unknown as SVGGraphicsElement;
      const siblings = Array.from(parent.children).filter((child) => child.id === wrapper.id);
      const index = siblings.indexOf(wrapper);
      const backdrop = wrapper.querySelector<SVGRectElement>(':scope > rect.child-diagram-backdrop');
      const wrapperCtm = wrapper.getScreenCTM();
      const parentCtm = parent.getScreenCTM();
      if (!backdrop || !wrapperCtm || !parentCtm)
        throw new Error(`Child wrapper #${wrapper.id} has no backdrop or CTM`);
      const nodeFrame = framesByLink[`${parent.id} ${wrapper.id}`]?.[index];
      const anchors = Array.from(parent.querySelectorAll(`a[href="#${wrapper.id}"]`)).filter(
        (anchor) => anchor.closest('g.child-diagram, svg') === parent
      );
      const shape = anchors[index]?.querySelector('.label-container, .basic, rect, circle, polygon');
      const drawn = shape?.getBoundingClientRect();
      return {
        id: wrapper.id,
        parentId: parent.id,
        opacity: getComputedStyle(wrapper).opacity,
        frame: mapped(wrapperCtm, {
          x: backdrop.x.baseVal.value,
          y: backdrop.y.baseVal.value,
          width: backdrop.width.baseVal.value,
          height: backdrop.height.baseVal.value
        }),
        nodeFrame: nodeFrame ? mapped(parentCtm, nodeFrame) : null,
        drawnNode: drawn ? { x: drawn.x, y: drawn.y, width: drawn.width, height: drawn.height } : null
      };
    });
  }, nodeFrames);
}

/**
 * Nesting in the initial view: every nested child is hidden (opacity 0; a child stays
 * hidden until it is targeted, so its parent node shows its own label) and lies inside the node
 * frame it is fitted into.
 */
export function evaluateNesting(children: readonly NestedChild[]): Failure[] {
  const failures: Failure[] = [];
  for (const child of children) {
    const name = `${child.parentId} > ${child.id}`;
    if (child.opacity !== '0') {
      failures.push({
        check: 'opacity',
        detail: `${name} has opacity ${child.opacity} (hidden until targeted)`
      });
    }
    if (!child.nodeFrame) {
      failures.push({ check: 'nesting', detail: `${name} has no node frame` });
    } else if (overhang(child.nodeFrame, child.frame) > NESTING_TOLERANCE_PX) {
      failures.push({
        check: 'nesting',
        detail: `${name} ${boxText(child.frame)} leaves its node frame ${boxText(child.nodeFrame)}`
      });
    }
  }
  return failures;
}

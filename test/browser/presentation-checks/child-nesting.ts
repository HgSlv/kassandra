import type { Page } from 'puppeteer' with { 'resolution-mode': 'import' };
import { Bounds, diagramCatalog, nodeBounds } from '../../../src/domain';
import { FRAME_SHAPE_SELECTOR } from '../../../src/adapters';
import { Failure } from './failure';
import { RecordedBuild } from '../../record-build';
import { Box, boxText, overhangPx } from './screen-box';

const NESTING_TOLERANCE_PX = 1;

/** Keyed by `<parent target id> <child target id>`, in the order of both the parent's anchors and its wrappers. */
export function linkNodeFrames({ diagrams, plan }: RecordedBuild): Record<string, Bounds[]> {
  const catalog = diagramCatalog(diagrams);
  const frames: Record<string, Bounds[]> = {};
  for (const link of plan.links) {
    const parent = catalog.get(link.parentName);
    const child = catalog.get(link.childName);
    if (!parent || !child) throw new Error(`Link ${link.parentName} -> ${link.childName} names an uncompiled diagram`);
    const key = `${parent.targetId} ${child.targetId}`;
    (frames[key] ??= []).push(nodeBounds(parent.nodes[link.nodeIndex]));
  }
  return frames;
}

export interface NestedChild {
  readonly id: string;
  readonly parentId: string;
  readonly opacity: string;
  readonly frame: Box;
  readonly nodeFrame: Box | null;
  readonly drawnNode: Box | null;
}

/** The n-th wrapper with an id inside a parent belongs to the n-th node of that parent linking to it. */
export async function nestedChildren(page: Page, nodeFrames: Record<string, Bounds[]>): Promise<NestedChild[]> {
  return page.evaluate(
    (framesByLink, frameShapeSelector) => {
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
        const shape = anchors[index]?.querySelector(frameShapeSelector);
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
    },
    nodeFrames,
    FRAME_SHAPE_SELECTOR
  );
}

/** In the initial view, where every child is hidden so that its node shows its own label. */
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
    } else if (overhangPx(child.nodeFrame, child.frame) > NESTING_TOLERANCE_PX) {
      failures.push({
        check: 'nesting',
        detail: `${name} ${boxText(child.frame)} leaves its node frame ${boxText(child.nodeFrame)}`
      });
    }
  }
  return failures;
}

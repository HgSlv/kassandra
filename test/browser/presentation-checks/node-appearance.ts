import type { Page } from '../../../src/adapters';
import { decodePng } from '../decode-png';
import { Failure } from './failure';
import { Box, WindowSize, boxText, isInside } from './screen-box';

export interface NodeStyle {
  readonly shapeFill: string | null;
  readonly labelColor: string | null;
  readonly labelSize: { readonly width: number; readonly height: number } | null;
}

/** Of the root's own nodes, not those of nested children. */
export async function rootNodeStyles(page: Page): Promise<NodeStyle[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('#camera > svg .node'))
      .filter((node) => !node.closest('.child-diagram'))
      .map((node) => {
        const shape = node.querySelector('rect, path, polygon, circle, ellipse');
        const label = node.querySelector('.nodeLabel') ?? node.querySelector('text');
        const rect = label?.getBoundingClientRect();
        return {
          shapeFill: shape ? getComputedStyle(shape).fill : null,
          labelColor: label ? getComputedStyle(label)[label.matches('text') ? 'fill' : 'color'] : null,
          labelSize: rect ? { width: rect.width, height: rect.height } : null
        };
      })
  );
}

export const MAX_HOVER_OUTLINE_PX = 4;

export interface HoverOutline {
  readonly element: string;
  readonly strokeWidth: string;
  readonly vectorEffect: string;
  readonly shapeScale: number;
  readonly drawnWidthPx: number;
}

export async function hoverOutlines(page: Page): Promise<HoverOutline[]> {
  return page.evaluate(() =>
    Array.from(
      document.querySelectorAll<SVGGraphicsElement>('a:hover > g > rect, a:hover > g > polygon, a:hover > g > circle')
    ).map((shape) => {
      const style = getComputedStyle(shape);
      const ctm = shape.getScreenCTM();
      if (!ctm) throw new Error('Hovered shape has no screen CTM');
      const shapeScale = Math.hypot(ctm.a, ctm.b);
      const strokeWidth = style.strokeWidth;
      const vectorEffect = style.getPropertyValue('vector-effect');
      return {
        element: `${shape.tagName}.${shape.getAttribute('class') ?? ''}`,
        strokeWidth,
        vectorEffect,
        shapeScale,
        drawnWidthPx: parseFloat(strokeWidth) * (vectorEffect === 'non-scaling-stroke' ? 1 : shapeScale)
      };
    })
  );
}

export interface LinkLabel {
  readonly href: string;
  readonly text: string;
  readonly box: Box | null;
  readonly translucentElements: string[];
  /** Null when the node has no filled shape. */
  readonly fill: string | null;
  /** Where the hidden child would draw over the node's fill, clear of its stroke and text. */
  readonly fillProbes: readonly { readonly x: number; readonly y: number }[];
}

/** The free space around the text of a small node can be thinner than one CSS pixel. */
const SCREENSHOT_SCALE = 4;

/** Of the active diagram itself, not of its nested children. */
export async function linkLabels(page: Page, activeId: string | null): Promise<LinkLabel[]> {
  return page.evaluate(
    ({ instanceId, screenshotPixelSize }) => {
      const instance = instanceId ? document.getElementById(instanceId) : document.querySelector('#camera > svg');
      if (!instance) return [];

      const labelElementsOf = (anchor: Element): Element[] => {
        const htmlLabels = Array.from(anchor.querySelectorAll('.nodeLabel'));
        return htmlLabels.length > 0 ? htmlLabels : Array.from(anchor.querySelectorAll('text'));
      };

      const unionBoxOf = (elements: Element[]) => {
        const rects = elements
          .map((element) => element.getBoundingClientRect())
          .filter((rect) => rect.width > 0 && rect.height > 0);
        if (rects.length === 0) return null;
        const x = Math.min(...rects.map((rect) => rect.left));
        const y = Math.min(...rects.map((rect) => rect.top));
        return {
          x,
          y,
          width: Math.max(...rects.map((rect) => rect.right)) - x,
          height: Math.max(...rects.map((rect) => rect.bottom)) - y
        };
      };

      const translucentHolders = (elements: Element[]): string[] => {
        const names = new Set<string>();
        for (const element of elements) {
          for (let current: Element | null = element; current; current = current.parentElement) {
            const opacity = getComputedStyle(current).opacity;
            if (opacity === '1') continue;
            const id = current.id ? `#${current.id}` : '';
            names.add(`${current.tagName}${id}.${current.getAttribute('class') ?? ''} opacity ${opacity}`);
          }
        }
        return Array.from(names);
      };

      const isFilled = (shape: Element): boolean =>
        !['none', 'transparent', 'rgba(0, 0, 0, 0)'].includes(getComputedStyle(shape).fill);

      const gridOver = (topLeft: DOMPoint, bottomRight: DOMPoint, inset: number): { x: number; y: number }[] => {
        const GRID_STEPS = 8;
        const points: { x: number; y: number }[] = [];
        for (let row = 0; row <= GRID_STEPS; row++) {
          for (let column = 0; column <= GRID_STEPS; column++) {
            points.push({
              x: topLeft.x + inset + ((bottomRight.x - topLeft.x - 2 * inset) * column) / GRID_STEPS,
              y: topLeft.y + inset + ((bottomRight.y - topLeft.y - 2 * inset) * row) / GRID_STEPS
            });
          }
        }
        return points;
      };

      const fillProbesOf = (anchor: Element, shape: SVGGeometryElement, wrapper: SVGGElement) => {
        const backdrop = wrapper.querySelector<SVGRectElement>(':scope > rect.child-diagram-backdrop');
        const wrapperCtm = wrapper.getScreenCTM();
        const shapeCtm = shape.getScreenCTM();
        if (!backdrop || !wrapperCtm || !shapeCtm) return [];
        const [x, y] = [backdrop.x.baseVal.value, backdrop.y.baseVal.value];
        const [width, height] = [backdrop.width.baseVal.value, backdrop.height.baseVal.value];
        const topLeft = new DOMPoint(x, y).matrixTransform(wrapperCtm);
        const bottomRight = new DOMPoint(x + width, y + height).matrixTransform(wrapperCtm);

        // The shape's stroke grows with the camera zoom, and so does its inner half.
        const strokeClearance = 3 * Math.max(screenshotPixelSize, Math.hypot(shapeCtm.a, shapeCtm.b));
        const textRects = Array.from(anchor.querySelectorAll('text, foreignObject')).map((text) =>
          text.getBoundingClientRect()
        );
        const isInWindow = (point: { x: number; y: number }): boolean =>
          point.x >= 0 && point.y >= 0 && point.x < window.innerWidth && point.y < window.innerHeight;
        const isOnText = (point: { x: number; y: number }): boolean =>
          textRects.some(
            (rect) =>
              point.x >= rect.left - strokeClearance &&
              point.x <= rect.right + strokeClearance &&
              point.y >= rect.top - strokeClearance &&
              point.y <= rect.bottom + strokeClearance
          );
        const screenToShape = shapeCtm.inverse();
        const isInShapeFill = (point: { x: number; y: number }): boolean => {
          const local = new DOMPoint(point.x, point.y).matrixTransform(screenToShape);
          const svgPoint = (document.documentElement as unknown as SVGSVGElement).createSVGPoint();
          svgPoint.x = local.x;
          svgPoint.y = local.y;
          return shape.isPointInFill(svgPoint);
        };
        return gridOver(topLeft, bottomRight, strokeClearance).filter(
          (point) => isInWindow(point) && !isOnText(point) && isInShapeFill(point)
        );
      };

      const anchors = Array.from(instance.querySelectorAll('a[href^="#diagram-"]')).filter(
        (anchor) => anchor.closest('g.child-diagram, svg') === instance
      );
      const linksSeenTo = new Map<string, number>();
      return anchors.map((anchor) => {
        const href = anchor.getAttribute('href');
        if (href === null) throw new Error('Anchor has no href');
        const copyIndex = linksSeenTo.get(href) ?? 0;
        linksSeenTo.set(href, copyIndex + 1);
        const wrapper = Array.from(instance.children).filter(
          (child) => child.id === href.slice(1) && child.matches('g.child-diagram')
        )[copyIndex] as SVGGElement | undefined;

        const labels = labelElementsOf(anchor);
        const shape = Array.from(
          anchor.querySelectorAll<SVGGeometryElement>('rect, path, polygon, circle, ellipse')
        ).find(isFilled);
        return {
          href,
          text: labels
            .map((label) => label.textContent ?? '')
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim(),
          box: unionBoxOf(labels),
          translucentElements: translucentHolders(labels),
          fill: shape ? getComputedStyle(shape).fill : null,
          fillProbes: shape && wrapper ? fillProbesOf(anchor, shape, wrapper) : []
        };
      });
    },
    { instanceId: activeId, screenshotPixelSize: 1 / SCREENSHOT_SCALE }
  );
}

export function evaluateLinkLabels(labels: readonly LinkLabel[], size: WindowSize): Failure[] {
  if (labels.length === 0) return [{ check: 'label', detail: 'the active diagram has no linking nodes' }];
  const failures: Failure[] = [];
  for (const label of labels) {
    const name = `node "${label.text}" (${label.href})`;
    if (!label.box || label.box.width <= 0 || label.box.height <= 0) {
      failures.push({ check: 'label', detail: `${name} has an empty label box` });
    } else if (!isInside(label.box, size)) {
      failures.push({
        check: 'label',
        detail: `${name} label ${boxText(label.box)} leaves ${size.width}x${size.height}`
      });
    }
    if (label.translucentElements.length > 0) {
      failures.push({ check: 'label', detail: `${name} label is not opaque: ${label.translucentElements.join('; ')}` });
    }
  }
  return failures;
}

const CHANNEL_TOLERANCE = 12;

const MIN_FILL_PROBES = 3;

/** Only their surroundings, because a sharp screenshot of the whole window delays the animations timed after it. */
async function coloursAt(page: Page, points: LinkLabel['fillProbes']): Promise<[number, number, number][]> {
  const left = Math.floor(Math.min(...points.map(({ x }) => x)));
  const top = Math.floor(Math.min(...points.map(({ y }) => y)));
  const right = Math.ceil(Math.max(...points.map(({ x }) => x))) + 1;
  const bottom = Math.ceil(Math.max(...points.map(({ y }) => y))) + 1;
  const clip = { x: left, y: top, width: right - left, height: bottom - top, scale: SCREENSHOT_SCALE };
  const screenshot = decodePng(Buffer.from(await page.screenshot({ type: 'png', encoding: 'binary', clip })));
  return points.map(({ x, y }) => screenshot.pixel((x - left) * SCREENSHOT_SCALE, (y - top) * SCREENSHOT_SCALE));
}

/** A visible child would draw its white backdrop over the probes; unfilled nodes, such as C4 boundaries, are skipped. */
export async function evaluateNodeFill(page: Page, labels: readonly LinkLabel[]): Promise<Failure[]> {
  const failures: Failure[] = [];
  for (const label of labels) {
    if (!label.fill) continue;
    const name = `node "${label.text}" (${label.href})`;
    if (label.fillProbes.length < MIN_FILL_PROBES) {
      failures.push({
        check: 'pixel',
        detail: `${name} keeps ${label.fillProbes.length} probe points (need ${MIN_FILL_PROBES})`
      });
      continue;
    }
    const expected = (label.fill.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map(Number);
    const colours = await coloursAt(page, label.fillProbes);
    const offColourProbes = label.fillProbes
      .map((probe, index) => ({ probe, actual: colours[index] }))
      .filter(({ actual }) => actual.some((channel, index) => Math.abs(channel - expected[index]) > CHANNEL_TOLERANCE));
    if (offColourProbes.length > 0) {
      const { probe, actual } = offColourProbes[0];
      failures.push({
        check: 'pixel',
        detail: `${name}: ${offColourProbes.length}/${label.fillProbes.length} probe pixels differ from its fill ${label.fill}, e.g. rgb(${actual.join(', ')}) at ${probe.x.toFixed(1)},${probe.y.toFixed(1)}`
      });
    }
  }
  return failures;
}

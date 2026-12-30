import type { Page } from 'puppeteer';
import { Png, decodePng } from '../decode-png';
import { Failure } from './failure';
import { Box, WindowSize, boxText, isInside } from './screen-box';

export interface NodeStyle {
  /** Computed fill of the node's first shape (rect, path, polygon, circle or ellipse). */
  readonly shapeFill: string | null;
  /** Computed text colour of the node's label (`.nodeLabel`, else its first text). */
  readonly labelColor: string | null;
  readonly labelSize: { readonly width: number; readonly height: number } | null;
}

/** Styles of the root diagram's own flowchart nodes (not those of nested child diagrams), in document order. */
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

/** Screen pixels a hovered node's outline may be drawn at. */
export const MAX_HOVER_OUTLINE_PX = 4;

export interface HoverOutline {
  readonly element: string;
  readonly strokeWidth: string;
  readonly vectorEffect: string;
  /** Scale of the shape's coordinates on screen (its screen CTM). */
  readonly ctmScale: number;
  /** Drawn width in screen pixels: the stroke width, times `ctmScale` unless the stroke does not scale. */
  readonly screenPx: number;
}

/** Every shape the hover outline rule currently applies to, with its drawn outline width. */
export async function hoverOutlines(page: Page): Promise<HoverOutline[]> {
  return page.evaluate(() =>
    Array.from(
      document.querySelectorAll<SVGGraphicsElement>('a:hover > g > rect, a:hover > g > polygon, a:hover > g > circle')
    ).map((shape) => {
      const style = getComputedStyle(shape);
      const ctm = shape.getScreenCTM();
      if (!ctm) throw new Error('Hovered shape has no screen CTM');
      const ctmScale = Math.hypot(ctm.a, ctm.b);
      const strokeWidth = style.strokeWidth;
      const vectorEffect = style.getPropertyValue('vector-effect');
      return {
        element: `${shape.tagName}.${shape.getAttribute('class') ?? ''}`,
        strokeWidth,
        vectorEffect,
        ctmScale,
        screenPx: parseFloat(strokeWidth) * (vectorEffect === 'non-scaling-stroke' ? 1 : ctmScale)
      };
    })
  );
}

export interface LinkLabel {
  readonly href: string;
  readonly text: string;
  /** Union of the label's client rects (`.nodeLabel` elements, else `text` elements). */
  readonly box: Box | null;
  /** The label elements and their ancestors whose computed opacity is not 1. */
  readonly translucent: string[];
  /** Computed fill of the node's first shape with a fill; null when its shapes are unfilled. */
  readonly fill: string | null;
  /**
   * Screen points where the hidden child linked from this node would draw over the node's own
   * fill: a 9x9 grid over the child's frame (its backdrop mapped through the wrapper's screen CTM)
   * inset by 3 px (more at root zooms above 1: the stroke grows with them), kept where the point lies in the window and in the fill of the node's shape
   * (`isPointInFill`) and outside every text/foreignObject client rect of the node grown by 3 px.
   */
  readonly probes: readonly { readonly x: number; readonly y: number }[];
}

/**
 * The linking nodes of the active diagram (the root when `activeId` is null, else the first
 * element with id `activeId`), excluding nodes of its nested children, in document order.
 */
export async function linkLabels(page: Page, activeId: string | null): Promise<LinkLabel[]> {
  return page.evaluate((active) => {
    const instance = active ? document.getElementById(active) : document.querySelector('#camera > svg');
    if (!instance) return [];
    const anchors = Array.from(instance.querySelectorAll('a[href^="#diagram-"]')).filter(
      (anchor) => anchor.closest('g.child-diagram, svg') === instance
    );
    const seen = new Map<string, number>();
    return anchors.map((anchor) => {
      const href = anchor.getAttribute('href');
      if (href === null) throw new Error('Anchor has no href');
      const index = seen.get(href) ?? 0;
      seen.set(href, index + 1);
      const htmlLabels = Array.from(anchor.querySelectorAll('.nodeLabel'));
      const labels = htmlLabels.length > 0 ? htmlLabels : Array.from(anchor.querySelectorAll('text'));
      const rects = labels
        .map((label) => label.getBoundingClientRect())
        .filter((rect) => rect.width > 0 && rect.height > 0);
      let box: { x: number; y: number; width: number; height: number } | null = null;
      if (rects.length > 0) {
        const x = Math.min(...rects.map((rect) => rect.left));
        const y = Math.min(...rects.map((rect) => rect.top));
        box = {
          x,
          y,
          width: Math.max(...rects.map((rect) => rect.right)) - x,
          height: Math.max(...rects.map((rect) => rect.bottom)) - y
        };
      }
      const translucent: string[] = [];
      for (const label of labels) {
        for (let current: Element | null = label; current; current = current.parentElement) {
          const opacity = getComputedStyle(current).opacity;
          if (opacity !== '1') {
            const name = `${current.tagName}${current.id ? `#${current.id}` : ''}.${current.getAttribute('class') ?? ''} opacity ${opacity}`;
            if (!translucent.includes(name)) translucent.push(name);
          }
        }
      }
      const shape = Array.from(
        anchor.querySelectorAll<SVGGeometryElement>('rect, path, polygon, circle, ellipse')
      ).find((candidate) => !['none', 'transparent', 'rgba(0, 0, 0, 0)'].includes(getComputedStyle(candidate).fill));
      const fill = shape ? getComputedStyle(shape).fill : null;

      const probes: { x: number; y: number }[] = [];
      const wrapper = Array.from(instance.children).filter(
        (child) => child.id === href.slice(1) && child.matches('g.child-diagram')
      )[index] as SVGGElement | undefined;
      const backdrop = wrapper?.querySelector<SVGRectElement>(':scope > rect.child-diagram-backdrop');
      const wrapperCtm = wrapper?.getScreenCTM();
      const shapeCtm = shape?.getScreenCTM();
      if (shape && backdrop && wrapperCtm && shapeCtm) {
        const topLeft = new DOMPoint(backdrop.x.baseVal.value, backdrop.y.baseVal.value).matrixTransform(wrapperCtm);
        const bottomRight = new DOMPoint(
          backdrop.x.baseVal.value + backdrop.width.baseVal.value,
          backdrop.y.baseVal.value + backdrop.height.baseVal.value
        ).matrixTransform(wrapperCtm);
        // The shape's stroke grows with the camera zoom, and so does its inner half.
        const inset = 3 * Math.max(1, Math.hypot(shapeCtm.a, shapeCtm.b));
        const textRects = Array.from(anchor.querySelectorAll('text, foreignObject')).map((text) =>
          text.getBoundingClientRect()
        );
        const toShape = shapeCtm.inverse();
        const steps = 8;
        for (let row = 0; row <= steps; row++) {
          for (let column = 0; column <= steps; column++) {
            const x = topLeft.x + inset + ((bottomRight.x - topLeft.x - 2 * inset) * column) / steps;
            const y = topLeft.y + inset + ((bottomRight.y - topLeft.y - 2 * inset) * row) / steps;
            if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) continue;
            const onText = textRects.some(
              (rect) =>
                x >= rect.left - inset && x <= rect.right + inset && y >= rect.top - inset && y <= rect.bottom + inset
            );
            if (onText) continue;
            const local = new DOMPoint(x, y).matrixTransform(toShape);
            const point = (document.documentElement as unknown as SVGSVGElement).createSVGPoint();
            point.x = local.x;
            point.y = local.y;
            if (!shape.isPointInFill(point)) continue;
            probes.push({ x, y });
          }
        }
      }
      const text = labels
        .map((label) => label.textContent ?? '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      return { href, text, box, translucent, fill, probes };
    });
  }, activeId);
}

/** Labels visible: each linking node's label has a non-empty box inside the window, and it and its ancestors are opaque. */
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
    if (label.translucent.length > 0) {
      failures.push({ check: 'label', detail: `${name} label is not opaque: ${label.translucent.join('; ')}` });
    }
  }
  return failures;
}

/** Per-channel difference a probed pixel may have from the node's computed fill. */
export const FILL_COLOUR_TOLERANCE = 12;

/** Probe points a filled linking node must keep for its pixel check. */
export const MIN_FILL_PROBES = 3;

/**
 * The node's own fill shows where its hidden child would draw: on a screenshot of the window,
 * every probe point of a filled linking node (see `LinkLabel.probes`; at least MIN_FILL_PROBES)
 * is within FILL_COLOUR_TOLERANCE per channel of the node shape's computed fill. A visible child
 * draws its white backdrop and its own diagram there. Unfilled nodes (a C4 boundary) are skipped.
 */
export function evaluateNodeFill(labels: readonly LinkLabel[], screenshot: Png): Failure[] {
  const failures: Failure[] = [];
  for (const label of labels) {
    if (!label.fill) continue;
    const name = `node "${label.text}" (${label.href})`;
    if (label.probes.length < MIN_FILL_PROBES) {
      failures.push({
        check: 'pixel',
        detail: `${name} keeps ${label.probes.length} probe points (need ${MIN_FILL_PROBES})`
      });
      continue;
    }
    const expected = (label.fill.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map(Number);
    const offColourProbes = label.probes
      .map((probe) => ({ probe, actual: screenshot.pixel(probe.x, probe.y) }))
      .filter(({ actual }) =>
        actual.some((channel, index) => Math.abs(channel - expected[index]) > FILL_COLOUR_TOLERANCE)
      );
    if (offColourProbes.length > 0) {
      const { probe, actual } = offColourProbes[0];
      failures.push({
        check: 'pixel',
        detail: `${name}: ${offColourProbes.length}/${label.probes.length} probe pixels differ from its fill ${label.fill}, e.g. rgb(${actual.join(', ')}) at ${probe.x.toFixed(1)},${probe.y.toFixed(1)}`
      });
    }
  }
  return failures;
}

export async function screenshotPng(page: Page): Promise<Png> {
  return decodePng(Buffer.from(await page.screenshot({ type: 'png', encoding: 'binary' })));
}

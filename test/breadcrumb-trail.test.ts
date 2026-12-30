import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { planPresentation, PresentationPlan } from '../src/domain';
import {
  buildTrail,
  CRUMB_SEPARATOR,
  ELLIPSIS,
  fitTrail,
  TrailEntry
} from '../src/infrastructure/emitting/breadcrumb-trail';

const placedAt = { frame: { x: 0, y: 0, width: 100, height: 50 }, translate: { x: 0, y: 0 } };
const viewBox = { x: 0, y: 0, width: 400, height: 300 };

/** The plan of diagrams given as name to the names their nodes link to, rooted at the first. */
const planOf = (linksByName: Record<string, string[]>): PresentationPlan =>
  planPresentation(
    Object.entries(linksByName).map(([name, linkedNames]) => ({
      name,
      targetId: `diagram-${name}`,
      viewBox,
      contentBounds: viewBox,
      nodes: linkedNames.map((linkedName, index) => ({ index, labels: [linkedName], ...placedAt }))
    })),
    Object.keys(linksByName)[0]
  );

const monospace = (text: string): number => Array.from(text).length * 10;
const SEPARATOR_WIDTH = monospace(CRUMB_SEPARATOR);
const entry = (name: string): TrailEntry => ({ name, targetId: `diagram-${name}` });
const labels = (crumbs: readonly { label: string }[]): string => crumbs.map((crumb) => crumb.label).join(' / ');

describe('buildTrail', () => {
  const plan = planOf({
    'system-context': ['Internet Banking System'],
    'Internet Banking System': ['component'],
    component: []
  });

  it('starts at the root child and ends with the target', () => {
    assert.deepEqual(buildTrail(plan, 'diagram-component'), [
      { name: 'Internet Banking System', targetId: 'diagram-Internet Banking System' },
      { name: 'component', targetId: 'diagram-component' }
    ]);
  });

  it('is empty for an unknown target', () => {
    assert.deepEqual(buildTrail(plan, 'diagram-nothing'), []);
  });

  it('follows the first link of a diagram linked twice and survives a cycle', () => {
    const cyclic = planOf({ root: ['a'], a: ['b'], b: ['a'] });
    assert.deepEqual(
      buildTrail(cyclic, 'diagram-b').map((crumb) => crumb.name),
      ['a', 'b']
    );
  });
});

describe('fitTrail', () => {
  it('links every crumb but the last up to its diagram', () => {
    const crumbs = fitTrail([entry('a'), entry('b'), entry('c')], 1000, monospace, SEPARATOR_WIDTH);
    assert.deepEqual(crumbs, [
      { label: 'a', targetId: 'diagram-a', backTo: 'a' },
      { label: 'b', targetId: 'diagram-b', backTo: 'b' },
      { label: 'c' }
    ]);
  });

  it('collapses the leading crumbs to a link to the deepest hidden one, keeping the last two whole', () => {
    const trail = ['first', 'second', 'third', 'fourth', 'fifth'].map(entry);
    // 5 crumbs take 25 chars + 4 separators of 3 = 370; "… / fourth / fifth" takes 180.
    const crumbs = fitTrail(trail, 200, monospace, SEPARATOR_WIDTH);
    assert.equal(labels(crumbs), `${ELLIPSIS} / fourth / fifth`);
    assert.equal(crumbs[0].targetId, 'diagram-third');
    assert.equal(crumbs[0].backTo, 'third');
    assert.equal(crumbs[2].targetId, undefined);
  });

  it('truncates a single over-long crumb with an ellipsis', () => {
    const crumbs = fitTrail([entry('authentication-and-authorization-service')], 100, monospace, SEPARATOR_WIDTH);
    assert.equal(crumbs[0].label, `authentic${ELLIPSIS}`);
    assert.ok(monospace(crumbs[0].label) <= 100);
  });

  it('fits a 5-level trail of long names, whatever the width', () => {
    const names = ['Customer relationship management', 'Order fulfilment pipeline', 'Warehouse stock adapter'];
    const trail = [...names, 'Inventory reconciliation worker', 'Nightly batch synchronisation job'].map(entry);
    for (const max of [120, 180, 260, 400, 700]) {
      const crumbs = fitTrail(trail, max, monospace, SEPARATOR_WIDTH);
      const width = monospace(labels(crumbs));
      assert.ok(width <= max, `${max}: "${labels(crumbs)}" is ${width} wide`);
      assert.ok(crumbs.length <= 3, 'at most "…" and the last two');
      assert.equal(crumbs.at(-1)?.targetId, undefined, 'the last crumb is the current one');
    }
    assert.equal(labels(fitTrail(trail, 400, monospace, SEPARATOR_WIDTH)).startsWith(ELLIPSIS), true);
  });

  it('never splits a surrogate pair when truncating', () => {
    const crumbs = fitTrail([entry('😀😀😀😀😀😀')], 40, (text) => Array.from(text).length * 10, SEPARATOR_WIDTH);
    assert.equal(crumbs[0].label, `😀😀😀${ELLIPSIS}`);
  });
});

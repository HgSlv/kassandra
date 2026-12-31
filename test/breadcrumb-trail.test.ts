import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { planPresentation, PresentationPlan } from '../src/domain';
import { buildTrail, CRUMB_SEPARATOR, ELLIPSIS, fitTrail, TrailEntry } from '../src/adapters/emitting/breadcrumb-trail';
import { diagram, node } from './domain/builders';

/** The first name is the root. */
const planOf = (linksByName: Record<string, string[]>): PresentationPlan =>
  planPresentation(
    Object.entries(linksByName).map(([name, linkedNames]) =>
      diagram(
        name,
        linkedNames.map((linkedName, index) => node(index, [linkedName]))
      )
    ),
    Object.keys(linksByName)[0]
  );

const monospace = (text: string): number => Array.from(text).length * 10;
const SEPARATOR_WIDTH = monospace(CRUMB_SEPARATOR);
const entry = (title: string): TrailEntry => ({ title, targetId: `diagram-${title}` });
const labels = (crumbs: readonly { label: string }[]): string => crumbs.map((crumb) => crumb.label).join(' / ');

describe('buildTrail', () => {
  const plan = planOf({
    'system-context': ['Internet Banking System'],
    'Internet Banking System': ['component'],
    component: []
  });

  it('starts at the root child and ends with the target', () => {
    assert.deepEqual(buildTrail(plan, 'diagram-component'), [
      { title: 'Internet Banking System', targetId: 'diagram-Internet Banking System' },
      { title: 'component', targetId: 'diagram-component' }
    ]);
  });

  it('shows the title of a diagram that has one, not its name', () => {
    const diagrams = [diagram('root', [node(0, ['api-2'])]), diagram('api-2', [])];
    const titled = planPresentation(diagrams, 'root', new Map(), new Map([['api-2', 'api']]));
    assert.deepEqual(
      buildTrail(titled, 'diagram-api-2').map((crumb) => crumb.title),
      ['api']
    );
  });

  it('is empty for an unknown target', () => {
    assert.deepEqual(buildTrail(plan, 'diagram-nothing'), []);
  });

  it('follows the first link of a diagram linked twice and survives a cycle', () => {
    const cyclic = planOf({ root: ['a'], a: ['b'], b: ['a'] });
    assert.deepEqual(
      buildTrail(cyclic, 'diagram-b').map((crumb) => crumb.title),
      ['a', 'b']
    );
  });
});

describe('fitTrail', () => {
  it('links every crumb but the last up to its diagram', () => {
    const crumbs = fitTrail([entry('a'), entry('b'), entry('c')], 1000, monospace, SEPARATOR_WIDTH);
    assert.deepEqual(crumbs, [
      { label: 'a', link: { targetId: 'diagram-a', title: 'a' } },
      { label: 'b', link: { targetId: 'diagram-b', title: 'b' } },
      { label: 'c' }
    ]);
  });

  it('collapses the leading crumbs to a link to the deepest hidden one, keeping the last two whole', () => {
    const trail = ['first', 'second', 'third', 'fourth', 'fifth'].map(entry);
    // 5 crumbs take 25 chars + 4 separators of 3 = 370; "… / fourth / fifth" takes 180.
    const crumbs = fitTrail(trail, 200, monospace, SEPARATOR_WIDTH);
    assert.equal(labels(crumbs), `${ELLIPSIS} / fourth / fifth`);
    assert.deepEqual(crumbs[0].link, { targetId: 'diagram-third', title: 'third' });
    assert.equal(crumbs[2].link, undefined);
  });

  it('truncates a single over-long crumb with an ellipsis', () => {
    const crumbs = fitTrail([entry('authentication-and-authorization-service')], 100, monospace, SEPARATOR_WIDTH);
    assert.equal(crumbs[0].label, `authentic${ELLIPSIS}`);
    assert.ok(monospace(crumbs[0].label) <= 100);
  });

  it('fits a 5-level trail of long names, whatever the width', () => {
    const names = ['Customer relationship management', 'Order fulfilment pipeline', 'Warehouse stock adapter'];
    const trail = [...names, 'Inventory reconciliation worker', 'Nightly batch synchronisation job'].map(entry);
    for (const maxWidth of [120, 180, 260, 400, 700]) {
      const crumbs = fitTrail(trail, maxWidth, monospace, SEPARATOR_WIDTH);
      const width = monospace(labels(crumbs));
      assert.ok(width <= maxWidth, `${maxWidth}: "${labels(crumbs)}" is ${width} wide`);
      assert.ok(crumbs.length <= 3, 'at most "…" and the last two');
      assert.equal(crumbs.at(-1)?.link, undefined, 'the last crumb is the current one');
    }
    assert.equal(labels(fitTrail(trail, 400, monospace, SEPARATOR_WIDTH)).startsWith(ELLIPSIS), true);
  });

  it('never splits a surrogate pair when truncating', () => {
    const crumbs = fitTrail([entry('😀😀😀😀😀😀')], 40, (text) => Array.from(text).length * 10, SEPARATOR_WIDTH);
    assert.equal(crumbs[0].label, `😀😀😀${ELLIPSIS}`);
  });
});

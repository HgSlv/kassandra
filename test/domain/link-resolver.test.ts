import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Diagram, DiagramNode, LinkResolver, planPresentation } from '../../src/domain';

const node = (index: number, labels: string[], area: number): DiagramNode => ({
  index,
  labels,
  area,
  frame: { x: 0, y: 0, width: 100, height: 50 },
  translate: { x: 0, y: 0 }
});

const diagram = (name: string, nodes: DiagramNode[] = [], size = 100): Diagram => ({
  name,
  targetId: `diagram-${name}`,
  viewBox: { x: 0, y: 0, width: size, height: size },
  contentBounds: { x: 0, y: 0, width: size, height: size },
  nodes,
  groups: []
});

const catalogOf = (...diagrams: Diagram[]) => new Map(diagrams.map((entry) => [entry.name, entry]));

describe('LinkResolver.resolveChildDiagramName', () => {
  const resolver = new LinkResolver(catalogOf(diagram('main'), diagram('Auth Service'), diagram('billing')));

  it('matches a diagram name exactly', () => {
    assert.equal(resolver.resolveChildDiagramName('billing', 'main'), 'billing');
  });

  it('matches a normalized name ignoring case and punctuation', () => {
    assert.equal(resolver.resolveChildDiagramName('auth-service', 'main'), 'Auth Service');
  });

  it('rejects a link to the current diagram', () => {
    assert.equal(resolver.resolveChildDiagramName('main', 'main'), null);
    assert.equal(resolver.resolveChildDiagramName('MAIN', 'main'), null);
  });

  it('returns null when nothing matches', () => {
    assert.equal(resolver.resolveChildDiagramName('Client', 'main'), null);
  });
});

describe('LinkResolver fallback rules', () => {
  it('picks the first node with the largest area as the fallback node', () => {
    const resolver = new LinkResolver(new Map());
    const nodes = [node(0, [], 10), node(1, [], 30), node(2, [], 30)];
    assert.equal(resolver.pickFallbackNode(nodes), nodes[1]);
    assert.equal(resolver.pickFallbackNode([]), null);
  });

  it('falls back to the largest diagram that is not current, processed or already used', () => {
    const resolver = new LinkResolver(
      catalogOf(diagram('main'), diagram('small', [], 10), diagram('huge', [], 900), diagram('large', [], 500))
    );
    assert.equal(resolver.findFallbackChild('main', new Set(['main']), new Set()), 'huge');
    assert.equal(resolver.findFallbackChild('main', new Set(['main', 'huge']), new Set()), 'large');
    assert.equal(resolver.findFallbackChild('main', new Set(['main']), new Set(['huge', 'large'])), 'small');
    assert.equal(resolver.findFallbackChild('main', new Set(['main', 'small', 'huge', 'large']), new Set()), null);
  });

  it('detects whether a diagram has nodes labelled with other diagram names', () => {
    const resolver = new LinkResolver(
      catalogOf(diagram('main', [node(0, ['child'], 1)]), diagram('child', [node(0, ['child'], 1)]))
    );
    assert.equal(resolver.hasLinkableChildren('main'), true);
    assert.equal(resolver.hasLinkableChildren('child'), false);
  });
});

describe('planPresentation linking', () => {
  it('links the largest unlabelled node to the largest unused diagram before labelled links', () => {
    const plan = planPresentation(
      [diagram('main', [node(0, ['Client'], 500), node(1, ['labelled'], 10)]), diagram('labelled'), diagram('big', [], 900)],
      'main'
    );
    assert.deepEqual(plan.links, [
      { parentName: 'main', nodeIndex: 0, childName: 'big', via: 'fallback' },
      { parentName: 'main', nodeIndex: 1, childName: 'labelled', via: 'label' }
    ]);
  });

  it('adds no fallback link once the parent already has a child', () => {
    const plan = planPresentation(
      [diagram('main', [node(0, ['labelled'], 10), node(1, ['Client'], 500)]), diagram('labelled'), diagram('big', [], 900)],
      'main'
    );
    assert.deepEqual(plan.links, [{ parentName: 'main', nodeIndex: 0, childName: 'labelled', via: 'label' }]);
  });

  it('orders steps as anchor, nested child steps, then the child wrapper', () => {
    const plan = planPresentation(
      [diagram('main', [node(0, ['mid'], 1)]), diagram('mid', [node(0, ['leaf'], 1)]), diagram('leaf')],
      'main'
    );
    assert.deepEqual(
      plan.steps.map((step) => `${step.kind}:${step.kind === 'anchor' ? step.diagramName : step.parentName}`),
      ['anchor:main', 'anchor:mid', 'child-wrapper:mid', 'child-wrapper:main']
    );
    assert.deepEqual(
      plan.cameraRules.map((rule) => rule.targetId),
      ['diagram-leaf', 'diagram-mid']
    );
  });

  it('rejects an unknown root', () => {
    assert.throws(() => planPresentation([diagram('main')], 'missing'), /Root diagram "missing" not found\./);
  });
});

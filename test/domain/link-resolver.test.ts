import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  Diagram,
  DiagramNode,
  findRepeatedLinks,
  findUnlinkedDiagrams,
  LinkResolver,
  planPresentation
} from '../../src/domain';

const node = (index: number, labels: string[]): DiagramNode => ({
  index,
  labels,
  frame: { x: 0, y: 0, width: 100, height: 50 },
  translate: { x: 0, y: 0 }
});

const diagram = (name: string, nodes: DiagramNode[] = [], size = 100): Diagram => ({
  name,
  targetId: `diagram-${name}`,
  viewBox: { x: 0, y: 0, width: size, height: size },
  contentBounds: { x: 0, y: 0, width: size, height: size },
  nodes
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

describe('LinkResolver.resolveNode', () => {
  const catalog = catalogOf(diagram('main'), diagram('auth'), diagram('billing'));

  it('prefers an explicit link over the name-match convention', () => {
    const resolver = new LinkResolver(catalog, new Map([['main', new Map([[0, 'billing']])]]));
    assert.deepEqual(resolver.resolveNode(node(0, ['auth']), 'main'), { childName: 'billing', via: 'manifest' });
  });

  it('uses the name-match convention for nodes without an explicit link', () => {
    const resolver = new LinkResolver(catalog, new Map([['main', new Map([[0, 'billing']])]]));
    assert.deepEqual(resolver.resolveNode(node(1, ['auth']), 'main'), { childName: 'auth', via: 'label' });
    assert.deepEqual(resolver.resolveNode(node(0, ['auth']), 'billing'), { childName: 'auth', via: 'label' });
  });

  it('gives a node that matches nothing no link', () => {
    const resolver = new LinkResolver(catalog);
    assert.equal(resolver.resolveNode(node(0, ['Client']), 'main'), null);
    assert.equal(resolver.resolveNode(node(0, ['main']), 'main'), null);
  });

  it('detects whether a diagram has nodes labelled with other diagram names', () => {
    const resolver = new LinkResolver(
      catalogOf(diagram('main', [node(0, ['child'])]), diagram('child', [node(0, ['child'])]))
    );
    assert.equal(resolver.hasLinkableChildren('main'), true);
    assert.equal(resolver.hasLinkableChildren('child'), false);
  });

  it('counts explicit links as linkable children', () => {
    const resolver = new LinkResolver(
      catalogOf(diagram('main', [node(0, ['Client'])]), diagram('child')),
      new Map([['main', new Map([[0, 'child']])]])
    );
    assert.equal(resolver.hasLinkableChildren('main'), true);
    assert.equal(resolver.hasLinkableChildren('child'), false);
  });
});

describe('planPresentation linking', () => {
  it('gives a parent without matching labels no link (there is no size-based fallback)', () => {
    const plan = planPresentation(
      [diagram('main', [node(0, ['Client']), node(1, ['Database'])]), diagram('big', [], 900)],
      'main'
    );
    assert.deepEqual(plan.links, []);
    assert.deepEqual(plan.steps, []);
  });

  it('links explicitly linked nodes and convention-matched nodes in node order', () => {
    const plan = planPresentation(
      [diagram('main', [node(0, ['Client']), node(1, ['labelled'])]), diagram('labelled'), diagram('big', [], 900)],
      'main',
      new Map([['main', new Map([[0, 'big']])]])
    );
    assert.deepEqual(plan.links, [
      { parentName: 'main', nodeIndex: 0, childName: 'big', via: 'manifest' },
      { parentName: 'main', nodeIndex: 1, childName: 'labelled', via: 'label' }
    ]);
  });

  it('links every node an explicit link resolved to', () => {
    const plan = planPresentation(
      [diagram('main', [node(0, ['User']), node(1, ['Server']), node(2, ['User'])]), diagram('login')],
      'main',
      new Map([
        [
          'main',
          new Map([
            [0, 'login'],
            [2, 'login']
          ])
        ]
      ])
    );
    assert.deepEqual(
      plan.links.map((link) => link.nodeIndex),
      [0, 2]
    );
  });

  it('orders steps as anchor, nested child steps, then the child wrapper', () => {
    const plan = planPresentation(
      [diagram('main', [node(0, ['mid'])]), diagram('mid', [node(0, ['leaf'])]), diagram('leaf')],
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

  it('lets the first placement entered own the camera rule, not a link back up a cycle', () => {
    const acyclic = planPresentation(
      [diagram('main', [node(0, ['A'])]), diagram('A', [node(0, ['B'])], 400), diagram('B', [], 300)],
      'main'
    );
    const cyclic = planPresentation(
      [diagram('main', [node(0, ['A'])]), diagram('A', [node(0, ['B'])], 400), diagram('B', [node(0, ['A'])], 300)],
      'main'
    );

    const ruleFor = (plan: typeof cyclic, name: string) => plan.cameraRules.find((rule) => rule.diagramName === name);
    assert.deepEqual(ruleFor(cyclic, 'A'), ruleFor(acyclic, 'A'));
    assert.deepEqual(
      cyclic.cameraRules.map((rule) => rule.diagramName),
      ['B', 'A']
    );
  });

  it('links a node back to the root view without placing the root or framing it', () => {
    const plan = planPresentation(
      [diagram('main', [node(0, ['child'])]), diagram('child', [node(0, ['main'])], 400)],
      'main'
    );

    assert.deepEqual(
      plan.steps.filter((step) => step.kind === 'anchor').map((step) => step.targetId),
      ['diagram-child', '']
    );
    assert.deepEqual(
      plan.cameraRules.map((rule) => rule.diagramName),
      ['child']
    );
    assert.deepEqual(
      plan.links.map((link) => link.childName),
      ['child']
    );
  });

  it('rejects an unknown root', () => {
    assert.throws(() => planPresentation([diagram('main')], 'missing'), /Root diagram "missing" not found\./);
  });
});

describe('findUnlinkedDiagrams', () => {
  it('lists every non-root diagram no planned link reaches, in catalog order', () => {
    const diagrams = [
      diagram('orphan'),
      diagram('main', [node(0, ['mid'])]),
      diagram('mid', [node(0, ['leaf'])]),
      diagram('leaf'),
      diagram('island', [node(0, ['orphan'])])
    ];
    assert.deepEqual(findUnlinkedDiagrams(diagrams, planPresentation(diagrams, 'main')), ['orphan', 'island']);
  });

  it('is empty when every diagram is linked', () => {
    const diagrams = [diagram('main', [node(0, ['Client'])]), diagram('auth')];
    const plan = planPresentation(diagrams, 'main', new Map([['main', new Map([[0, 'auth']])]]));
    assert.deepEqual(findUnlinkedDiagrams(diagrams, plan), []);
  });
});

describe('findRepeatedLinks', () => {
  it('lists a child placed by nodes with different labels or parents, in link order', () => {
    const diagrams = [
      diagram('main', [node(0, ['Client']), node(1, ['auth']), node(2, ['mid'])]),
      diagram('mid', [node(0, ['Login', 'second label'])]),
      diagram('auth')
    ];
    const explicit = new Map([
      ['main', new Map([[0, 'auth']])],
      ['mid', new Map([[0, 'auth']])]
    ]);
    assert.deepEqual(findRepeatedLinks(diagrams, planPresentation(diagrams, 'main', explicit)), [
      {
        childName: 'auth',
        placements: [
          { parentName: 'main', nodeLabel: 'Client' },
          { parentName: 'main', nodeLabel: 'auth' },
          { parentName: 'mid', nodeLabel: 'Login' }
        ]
      }
    ]);
  });

  it('counts nodes of one parent sharing a label once, as a sequence diagram draws each participant twice', () => {
    const diagrams = [diagram('main', [node(0, ['Server']), node(1, ['User']), node(2, ['Server'])]), diagram('login')];
    const plan = planPresentation(
      diagrams,
      'main',
      new Map([
        [
          'main',
          new Map([
            [0, 'login'],
            [2, 'login']
          ])
        ]
      ])
    );
    assert.equal(plan.links.length, 2);
    assert.deepEqual(findRepeatedLinks(diagrams, plan), []);
  });

  it('names an unlabelled node by its index', () => {
    const diagrams = [diagram('main', [node(0, []), node(1, ['Client'])]), diagram('auth')];
    const plan = planPresentation(
      diagrams,
      'main',
      new Map([
        [
          'main',
          new Map([
            [0, 'auth'],
            [1, 'auth']
          ])
        ]
      ])
    );
    assert.deepEqual(findRepeatedLinks(diagrams, plan), [
      {
        childName: 'auth',
        placements: [
          { parentName: 'main', nodeLabel: 'node 0' },
          { parentName: 'main', nodeLabel: 'Client' }
        ]
      }
    ]);
  });
});

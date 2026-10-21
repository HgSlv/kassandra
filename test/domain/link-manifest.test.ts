import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Diagram, DiagramNode, ManifestError, resolveLinkManifest } from '../../src/domain';

const node = (index: number, labels: string[]): DiagramNode => ({
  index,
  labels,
  frame: { x: 0, y: 0, width: 100, height: 50 },
  translate: { x: 0, y: 0 }
});

const diagram = (name: string, nodes: DiagramNode[] = []): Diagram => ({
  name,
  targetId: `diagram-${name}`,
  viewBox: { x: 0, y: 0, width: 100, height: 100 },
  contentBounds: { x: 0, y: 0, width: 100, height: 100 },
  nodes,
  groups: []
});

const diagrams = [
  diagram('auth', [node(0, ['User']), node(1, ['Server']), node(2, ['User']), node(3, ['Server'])]),
  diagram('main', [node(0, ['Client']), node(1, ['auth']), node(2, ['Database'])]),
  diagram('Payment Service', [node(0, ['Payment Service', '[SYSTEM]'])])
];

const toObject = (links: ReturnType<typeof resolveLinkManifest>) =>
  Object.fromEntries([...links].map(([name, targets]) => [name, Object.fromEntries(targets)]));

/** The problems reported for `raw`, failing when it is accepted. */
const problemsOf = (raw: unknown): readonly string[] => {
  try {
    resolveLinkManifest(raw, diagrams);
  } catch (error) {
    assert.ok(error instanceof ManifestError, `expected a ManifestError, got ${String(error)}`);
    assert.equal(error.message, error.problems.join('\n'));
    return error.problems;
  }
  assert.fail('expected the manifest to be rejected');
};

describe('resolveLinkManifest: valid manifests', () => {
  it('declares no links when there is no manifest', () => {
    assert.deepEqual(toObject(resolveLinkManifest(undefined, diagrams)), {});
  });

  it('accepts an empty links list', () => {
    assert.deepEqual(toObject(resolveLinkManifest({ links: [] }, diagrams)), {});
  });

  it('resolves a node by exact label', () => {
    const links = resolveLinkManifest({ links: [{ diagram: 'main', node: 'Client', target: 'auth' }] }, diagrams);
    assert.deepEqual(toObject(links), { main: { 0: 'auth' } });
  });

  it('resolves a node by normalized label when no label matches exactly', () => {
    const links = resolveLinkManifest({ links: [{ diagram: 'main', node: 'DATA-base', target: 'auth' }] }, diagrams);
    assert.deepEqual(toObject(links), { main: { 2: 'auth' } });
  });

  it('links every node that matches', () => {
    const links = resolveLinkManifest({ links: [{ diagram: 'auth', node: 'user', target: 'main' }] }, diagrams);
    assert.deepEqual(toObject(links), { auth: { 0: 'main', 2: 'main' } });
  });

  it('accepts a node labelled with its own diagram name and repeated identical entries', () => {
    const entry = { diagram: 'Payment Service', node: 'Payment Service', target: 'main' };
    assert.deepEqual(toObject(resolveLinkManifest({ links: [entry, entry] }, diagrams)), {
      'Payment Service': { 0: 'main' }
    });
  });
});

describe('resolveLinkManifest: errors', () => {
  it('rejects a manifest that is not an object', () => {
    assert.deepEqual(problemsOf([]), ['kassandra.json: expected an object with a "links" array']);
    assert.deepEqual(problemsOf(null), ['kassandra.json: expected an object with a "links" array']);
  });

  it('rejects unknown top-level keys and a missing or non-array links', () => {
    assert.deepEqual(problemsOf({ link: [] }), [
      'kassandra.json: unknown key "link"',
      'kassandra.json: "links" is missing'
    ]);
    assert.deepEqual(problemsOf({ links: {} }), ['kassandra.json: "links" must be an array']);
  });

  it('rejects malformed entries: wrong type, unknown keys, missing or non-string fields', () => {
    assert.deepEqual(
      problemsOf({
        links: ['main', { diagram: 'main', node: 'Client', target: 'auth', via: 'x' }, { diagram: 'main', node: 3 }]
      }),
      [
        'kassandra.json links[0]: expected an object with "diagram", "node" and "target"',
        'kassandra.json links[1]: unknown key "via"',
        'kassandra.json links[2]: "node" must be a non-empty string',
        'kassandra.json links[2]: "target" is missing'
      ]
    );
  });

  it('names an unknown diagram, target and node, and a self-link', () => {
    assert.deepEqual(
      problemsOf({
        links: [
          { diagram: 'main', node: 'Client', target: 'authh' },
          { diagram: 'x', node: 'Client', target: 'auth' },
          { diagram: 'main', node: 'Foo', target: 'auth' },
          { diagram: 'main', node: 'Client', target: 'main' }
        ]
      }),
      [
        'kassandra.json links[0]: target "authh" is not a diagram (diagrams: auth, main, Payment Service)',
        'kassandra.json links[1]: diagram "x" is not a diagram (diagrams: auth, main, Payment Service)',
        'kassandra.json links[2]: node "Foo" not found in diagram "main" (nodes: Client, auth, Database)',
        'kassandra.json links[3]: diagram "main" cannot link to itself'
      ]
    );
  });

  it('lists each node name once in a not-found error', () => {
    assert.deepEqual(problemsOf({ links: [{ diagram: 'auth', node: 'Client', target: 'main' }] }), [
      'kassandra.json links[0]: node "Client" not found in diagram "auth" (nodes: User, Server)'
    ]);
  });

  it('rejects two entries that link the same node to different targets', () => {
    assert.deepEqual(
      problemsOf({
        links: [
          { diagram: 'main', node: 'Client', target: 'auth' },
          { diagram: 'main', node: 'client', target: 'Payment Service' }
        ]
      }),
      ['kassandra.json links[1]: node "client" in diagram "main" is already linked to "auth" by links[0]']
    );
  });

  it('reports every problem together', () => {
    assert.equal(
      problemsOf({
        extra: true,
        links: [
          { diagram: 'main', node: 'Foo', target: 'auth' },
          { diagram: 'main', node: 'Client', target: 'nope' }
        ]
      }).length,
      3
    );
  });
});

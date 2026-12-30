import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildFromRenders, labelledBox } from './hand-written-renders';

const SVG_NS = 'xmlns="http://www.w3.org/2000/svg"';

const renders: Record<string, string> = {
  main: `<svg ${SVG_NS} viewBox="0 0 400 300">${labelledBox('User', 0, 0)}${labelledBox('Server', 200, 0)}<line x1="75" y1="65" x2="75" y2="235"/>${labelledBox('User', 0, 235)}${labelledBox('Server', 200, 235)}</svg>`,
  login: `<svg ${SVG_NS} viewBox="0 0 200 100">${labelledBox('Session', 0, 0)}</svg>`
};

const anchorsTo = (svg: string, targetId: string): number => svg.split(`<a href="#${targetId}">`).length - 1;

describe('explicit links on a sequence-diagram-like set', () => {
  it('links every participant box the manifest names, and nothing warns', async () => {
    const { svg, warnings } = await buildFromRenders(renders, {
      manifest: { links: [{ diagram: 'main', node: 'server', target: 'login' }] }
    });
    assert.equal(anchorsTo(svg, 'diagram-login'), 2);
    assert.match(svg, /<a href="#diagram-login"><title>Open login diagram<\/title><g><rect x="200" y="0"/);
    assert.deepEqual(warnings, []);
  });

  it('warns when a child is linked from several distinct nodes, naming each placement', async () => {
    const { svg, warnings } = await buildFromRenders(renders, {
      manifest: {
        links: [
          { diagram: 'main', node: 'Server', target: 'login' },
          { diagram: 'main', node: 'User', target: 'login' }
        ]
      }
    });
    assert.equal(anchorsTo(svg, 'diagram-login'), 4);
    assert.deepEqual(warnings, [
      'diagram "login" is linked from 2 nodes (main/User, main/Server); zooming goes to the first placement'
    ]);
  });

  it('links nothing from main without a manifest, so login is reached from a generated overview', async () => {
    const { svg, warnings } = await buildFromRenders(renders);
    assert.equal(anchorsTo(svg, 'diagram-login'), 1);
    assert.equal(anchorsTo(svg, 'diagram-main'), 1);
    assert.deepEqual(warnings, ['1 diagram is not linked from "main"; it is reachable from a generated overview']);
  });
});

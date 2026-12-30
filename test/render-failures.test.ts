import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildFromRenders, labelledBox } from './hand-written-renders';

const SVG_NS = 'xmlns="http://www.w3.org/2000/svg"';

const renders: Record<string, string> = {
  main: `<svg ${SVG_NS} viewBox="0 0 400 100">${labelledBox('Login', 0, 0)}${labelledBox('Pay', 200, 0)}</svg>`,
  login: `<svg ${SVG_NS} viewBox="0 0 200 100">${labelledBox('Session', 0, 0)}</svg>`,
  pay: `<svg ${SVG_NS} viewBox="0 0 200 100">${labelledBox('Card', 0, 0)}</svg>`
};

const build = (failing: Record<string, string>, manifest?: object) => buildFromRenders(renders, { failing, manifest });

describe('a diagram that fails to render', () => {
  it('is skipped with a warning naming it and quoting the first line of the message', async () => {
    const { svg, warnings } = await build({ login: 'No diagram type detected\nsecond line' });

    assert.deepEqual(warnings, ['diagram "login" could not be rendered and was skipped: No diagram type detected']);
    assert.ok(svg.includes('href="#diagram-pay"'));
    assert.ok(!svg.includes('diagram-login'));
  });

  it('drops manifest links to it, and from it, with a warning instead of failing the build', async () => {
    const { warnings } = await build(
      { login: 'bad' },
      {
        links: [
          { diagram: 'main', node: 'Login', target: 'login' },
          { diagram: 'login', node: 'Session', target: 'pay' },
          { diagram: 'main', node: 'Pay', target: 'pay' }
        ]
      }
    );

    assert.deepEqual(warnings, [
      'diagram "login" could not be rendered and was skipped: bad',
      'kassandra.json links[0] was skipped: diagram "login" could not be rendered',
      'kassandra.json links[1] was skipped: diagram "login" could not be rendered'
    ]);
  });

  it('numbers a manifest problem by its place in the file when an earlier link was skipped', async () => {
    await assert.rejects(
      build(
        { login: 'bad' },
        {
          links: [
            { diagram: 'main', node: 'Login', target: 'login' },
            { diagram: 'main', node: 'Database', target: 'pay' }
          ]
        }
      ),
      /^ManifestError: kassandra\.json links\[1\]: node "Database" not found/
    );
  });

  it('fails the build naming the root when the root is the one that failed', async () => {
    await assert.rejects(build({ main: 'Parse error on line 3\nExpecting X' }), {
      message: 'Root diagram "main" could not be rendered: Parse error on line 3'
    });
  });
});

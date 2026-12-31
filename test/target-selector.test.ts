import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { targetClasses, presentationWhileTargeted } from '../src/adapters/emitting/target-selector';

function matchesWhileTargetHas(classes: readonly string[], selector: string): boolean {
  const absent = Array.from(selector.matchAll(/:not\(:has\(\.([\w-]+):target\)\)/g), ([, name]) => name);
  const present = Array.from(
    selector.replace(/:not\(.*?\)\)/g, '').matchAll(/:has\(\.([\w-]+):target\)/g),
    ([, name]) => name
  );
  return present.every((name) => classes.includes(name)) && !absent.some((name) => classes.includes(name));
}

describe('presentationWhileTargeted', () => {
  it('tells every target apart, also around a power of two', () => {
    for (const count of [1, 8, 9]) {
      const numbers = Array.from({ length: count }, (_, number) => number);
      for (const target of numbers) {
        const classes = ['child-diagram', ...targetClasses(target, count)];
        assert.deepEqual(
          numbers.filter((number) => matchesWhileTargetHas(classes, presentationWhileTargeted(number, count))),
          [target],
          `target ${target} of ${count}`
        );
      }
    }
  });

  it('searches for a handful of classes, however many targets there are', () => {
    const selectors = Array.from({ length: 1000 }, (_, number) => presentationWhileTargeted(number, 1000)).join('');
    assert.equal(new Set(selectors.match(/:has\([^)]*\)/g)).size, 11);
  });
});

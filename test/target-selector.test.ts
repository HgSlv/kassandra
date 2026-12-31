import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { targetClasses, whileTargeted } from '../src/adapters/emitting/target-selector';

/** Whether the selector holds while the only target is a child diagram with these classes. */
function holds(selector: string, classes: readonly string[]): boolean {
  const absent = Array.from(selector.matchAll(/:not\(:has\(\.([\w-]+):target\)\)/g), ([, name]) => name);
  const present = Array.from(
    selector.replace(/:not\(.*?\)\)/g, '').matchAll(/:has\(\.([\w-]+):target\)/g),
    ([, name]) => name
  );
  return present.every((name) => classes.includes(name)) && !absent.some((name) => classes.includes(name));
}

describe('whileTargeted', () => {
  it('tells every target apart, also around a power of two', () => {
    for (const count of [1, 8, 9]) {
      const numbers = Array.from({ length: count }, (_, number) => number);
      for (const target of numbers) {
        const classes = ['child-diagram', ...targetClasses(target, count)];
        assert.deepEqual(
          numbers.filter((number) => holds(whileTargeted(number, count), classes)),
          [target],
          `target ${target} of ${count}`
        );
      }
    }
  });

  it('searches for a handful of classes, however many targets there are', () => {
    const selectors = Array.from({ length: 1000 }, (_, number) => whileTargeted(number, 1000)).join('');
    assert.equal(new Set(selectors.match(/:has\([^)]*\)/g)).size, 11);
  });
});

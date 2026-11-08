import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { assignTargetIds } from '../../src/domain';

const idsOf = (...names: string[]): string[] => Array.from(assignTargetIds(names).values());

describe('assignTargetIds', () => {
  it('gives every name its plain slug when the slugs differ', () => {
    assert.deepEqual(idsOf('main', 'Auth Service'), ['diagram-main', 'diagram-auth-service']);
  });

  it('keeps the plain slug for the first of names that differ only by punctuation', () => {
    assert.deepEqual(idsOf('foo-bar', 'foo_bar'), ['diagram-foo-bar', 'diagram-foo-bar-2']);
  });

  it('numbers names with no ASCII letters, whose slug is the same fallback', () => {
    assert.deepEqual(idsOf('架構', '概要', '设计'), ['diagram-root', 'diagram-root-2', 'diagram-root-3']);
  });

  it('does not hand out an id that a later name already has as its own slug', () => {
    assert.deepEqual(idsOf('foo', 'foo ', 'foo-2'), ['diagram-foo', 'diagram-foo-2', 'diagram-foo-2-2']);
  });

  it('is keyed by name, in the order given', () => {
    assert.deepEqual(Array.from(assignTargetIds(['b', 'a']).keys()), ['b', 'a']);
  });
});

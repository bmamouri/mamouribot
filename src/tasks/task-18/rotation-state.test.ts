import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rotationOrder, sliceFromCursor } from './rotation-state.js';

test('rotationOrder starts at the pointer and visits every portal once', () => {
  const portals = ['الف', 'ب', 'پ', 'ت', 'ث'];
  assert.deepEqual(rotationOrder(portals, 3).map(x => x.portal), ['ت', 'ث', 'الف', 'ب', 'پ']);
  assert.deepEqual(rotationOrder(portals, 3).map(x => x.index), [3, 4, 0, 1, 2]);
});

test('rotationOrder wraps an out-of-range pointer (the list shrank since it was saved)', () => {
  assert.deepEqual(rotationOrder(['الف', 'ب'], 7).map(x => x.portal), ['ب', 'الف']);
});

test('rotationOrder on an empty list is a no-op', () => {
  assert.deepEqual(rotationOrder([], 5), []);
});

test('sliceFromCursor advances and wraps', () => {
  const items = [1, 2, 3, 4, 5];
  const a = sliceFromCursor(items, 0, 3);
  assert.deepEqual(a.slice, [1, 2, 3]);
  assert.equal(a.nextCursor, 3);

  const b = sliceFromCursor(items, a.nextCursor, 3);
  assert.deepEqual(b.slice, [4, 5, 1]); // wraps
  assert.equal(b.nextCursor, 1);
});

test('sliceFromCursor on an empty list is a no-op', () => {
  const r = sliceFromCursor([], 4, 10);
  assert.deepEqual(r.slice, []);
  assert.equal(r.nextCursor, 0);
});

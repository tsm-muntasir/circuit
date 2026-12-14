import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { canRedo, canUndo, commit, createHistory, redo, undo } from './history.ts';

describe('history', () => {
  it('undoes and redoes in order', () => {
    let h = createHistory('a');
    h = commit(h, 'b');
    h = commit(h, 'c');
    assert.equal(h.present, 'c');
    h = undo(h);
    assert.equal(h.present, 'b');
    h = undo(h);
    assert.equal(h.present, 'a');
    assert.equal(canUndo(h), false);
    h = redo(h);
    h = redo(h);
    assert.equal(h.present, 'c');
    assert.equal(canRedo(h), false);
  });

  it('clears redo when a new change is made after undo', () => {
    let h = commit(commit(createHistory(1), 2), 3);
    h = undo(h);
    h = commit(h, 99);
    assert.equal(canRedo(h), false);
    assert.equal(h.present, 99);
  });

  it('ignores a commit of the same object, so a no-op is not an undo step', () => {
    const state = { n: 1 };
    const h = createHistory(state);
    assert.equal(commit(h, state), h);
  });

  it('does nothing when there is nothing to undo or redo', () => {
    const h = createHistory('only');
    assert.equal(undo(h), h);
    assert.equal(redo(h), h);
  });

  it('keeps at most `limit` undo steps, dropping the oldest', () => {
    let h = createHistory(0);
    for (let i = 1; i <= 10; i += 1) h = commit(h, i, 3);
    assert.equal(h.past.length, 3);
    assert.deepEqual(h.past, [7, 8, 9]);
    for (let i = 0; i < 3; i += 1) h = undo(h);
    assert.equal(h.present, 7);
    assert.equal(canUndo(h), false);
  });

  it('returns to a byte-identical state after undoing a random sequence', () => {
    const states = [{ v: 0 }];
    let h = createHistory(states[0]!);
    let seed = 12345;
    const next = (): number => (seed = (seed * 1103515245 + 12345) % 2147483648);
    for (let i = 0; i < 50; i += 1) {
      const s = { v: next() };
      states.push(s);
      h = commit(h, s);
    }
    for (let i = 49; i >= 0; i -= 1) {
      h = undo(h);
      assert.equal(h.present, states[i]);
    }
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  GROUP_WINDOW_MS,
  HISTORY_LIMIT,
  canRedo,
  canUndo,
  commit,
  createHistory,
  redo,
  reset,
  undo,
} from './history.ts';

describe('history', () => {
  it('undoes and redoes in order', () => {
    let h = createHistory(0);
    h = commit(h, 1);
    h = commit(h, 2);
    assert.equal(h.present, 2);
    h = undo(h);
    assert.equal(h.present, 1);
    h = undo(h);
    assert.equal(h.present, 0);
    assert.ok(!canUndo(h) && canRedo(h));
    assert.equal(undo(h), h);
    h = redo(redo(h));
    assert.equal(h.present, 2);
    assert.equal(redo(h), h);
  });

  it('forgets the redo steps when something new is done after an undo', () => {
    let h = commit(commit(createHistory(0), 1), 2);
    h = undo(h);
    h = commit(h, 9);
    assert.deepEqual(h.future, []);
    assert.equal(undo(h).present, 1);
  });

  it('records nothing when the value did not change', () => {
    const h = createHistory({ a: 1 });
    assert.equal(commit(h, h.present), h);
  });

  it('merges steps of one gesture made close together, and not others', () => {
    let h = createHistory(0);
    h = commit(h, 1, { group: 'knob', now: 1000 });
    h = commit(h, 2, { group: 'knob', now: 1000 + GROUP_WINDOW_MS - 1 });
    h = commit(h, 3, { group: 'knob', now: 1000 + GROUP_WINDOW_MS });
    assert.equal(h.past.length, 1, 'one step for the whole gesture');
    h = commit(h, 4, { group: 'knob', now: 1000 + GROUP_WINDOW_MS * 5 });
    assert.equal(h.past.length, 2, 'a pause starts a new step');
    h = commit(h, 5, { group: 'other', now: 1000 + GROUP_WINDOW_MS * 5 + 1 });
    assert.equal(h.past.length, 3, 'a different group starts a new step');
    h = commit(h, 6, { now: 0 });
    assert.equal(h.past.length, 4, 'a step with no group never merges');
    assert.equal(
      undo(commit(commit(createHistory(0), 1, { group: 'a', now: 0 }), 2, { group: 'a', now: 1 }))
        .present,
      0,
    );
  });

  it('keeps at most the limit of steps', () => {
    let h = createHistory(0);
    for (let i = 1; i <= HISTORY_LIMIT + 50; i += 1) h = commit(h, i);
    assert.equal(h.past.length, HISTORY_LIMIT);
  });

  it('starts afresh without steps', () => {
    const h = reset('loaded');
    assert.deepEqual([h.past, h.future, h.present], [[], [], 'loaded']);
  });
});

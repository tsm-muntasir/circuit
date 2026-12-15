import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { applyEdit, createBench } from './document.ts';
import type { BenchDocument } from './document.ts';
import { parseSeatLabel, seatLabel } from './labels.ts';

const one = (): BenchDocument => createBench('d', 't', '2026-12-14T00:00:00.000Z');
const two = (): BenchDocument =>
  applyEdit(one(), { type: 'addBoard', model: 'bb-400', x: 0, y: -200 }).doc;

describe('seat labels', () => {
  it('name a hole as the board is printed, and add the board only when there are several', () => {
    assert.equal(seatLabel(one(), { kind: 'hole', boardId: 'b1', hole: 't/12/e' }), 'e12');
    assert.equal(seatLabel(one(), { kind: 'hole', boardId: 'b1', hole: 'rp-top/5' }), 'T+5');
    assert.equal(seatLabel(two(), { kind: 'hole', boardId: 'b2', hole: 't/3/a' }), 'b2:a3');
  });

  it('name a loose end, a part terminal and an instrument jack', () => {
    let doc = applyEdit(one(), { type: 'add', objectType: 'resistor', x: -300, y: -250 }).doc;
    doc = applyEdit(doc, { type: 'add', objectType: 'psu', x: 100, y: -250 }).doc;
    assert.equal(seatLabel(doc, { kind: 'free', x: 1, y: 2 }), '·');
    assert.equal(seatLabel(doc, { kind: 'terminal', partId: 'p1', terminal: 'A' }), 'R1.A');
    assert.equal(seatLabel(doc, { kind: 'jack', instrumentId: 'i1', jack: 'POS' }), 'PSU1.POS');
    assert.equal(seatLabel(doc, { kind: 'terminal', partId: 'p9', terminal: 'B' }), 'p9.B');
    assert.equal(seatLabel(doc, { kind: 'hole', boardId: 'zz', hole: 'q' }), 'q');
  });

  it('are read back, for the first board without a prefix and for any board with one', () => {
    assert.deepEqual(parseSeatLabel(two(), 'E12'), { kind: 'hole', boardId: 'b1', hole: 't/12/e' });
    assert.deepEqual(parseSeatLabel(two(), ' b2 : a3 '), {
      kind: 'hole',
      boardId: 'b2',
      hole: 't/3/a',
    });
    assert.deepEqual(parseSeatLabel(two(), 'b1:t-7'), {
      kind: 'hole',
      boardId: 'b1',
      hole: 'rn-top/7',
    });
  });

  it('are refused when they name no hole: a hole off the board, a board that is not there, nonsense', () => {
    assert.equal(parseSeatLabel(two(), 'b2:a40'), undefined, 'the half-size board has 30 columns');
    assert.equal(parseSeatLabel(two(), 'b9:a1'), undefined);
    assert.equal(parseSeatLabel(two(), 'hello'), undefined);
    assert.equal(parseSeatLabel(two(), ''), undefined);
    assert.equal(parseSeatLabel({ ...one(), boards: [] }, 'a1'), undefined);
  });

  it('round trip for every hole of a board', () => {
    const doc = two();
    for (const hole of ['t/1/a', 't/30/j', 'rn-bot/25', 'rp-top/1']) {
      const seat = { kind: 'hole' as const, boardId: 'b2', hole };
      assert.deepEqual(parseSeatLabel(doc, seatLabel(doc, seat)), seat);
    }
  });
});

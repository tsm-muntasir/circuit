import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  BREADBOARD_MODELS,
  allHoles,
  boardSize,
  findBreadboardModel,
  holeLabel,
  holePosition,
  nearestHole,
  parseHoleId,
  parseHoleLabel,
  railHoleId,
  stripBox,
  stripHoles,
  stripOf,
  terminalHoleId,
  tiePoints,
} from './breadboard.ts';
import type { BreadboardModel } from './breadboard.ts';
import { PITCH } from './geometry.ts';

const model = (id: string): BreadboardModel => findBreadboardModel(id)!;
const near = (a: number, b: number, eps = 1e-9): boolean => Math.abs(a - b) < eps;

describe('breadboard models', () => {
  it('have the tie points their names promise', () => {
    assert.equal(tiePoints(model('bb-830')), 830);
    assert.equal(tiePoints(model('bb-830-split')), 830);
    assert.equal(tiePoints(model('bb-400')), 400);
    assert.equal(tiePoints(model('bb-170')), 170);
  });

  it('list every hole exactly once', () => {
    for (const m of BREADBOARD_MODELS) {
      const ids = [...allHoles(m)];
      assert.equal(ids.length, tiePoints(m), m.id);
      assert.equal(new Set(ids).size, ids.length, m.id);
    }
  });

  it('have a split rail with a break only on the split model', () => {
    assert.equal(model('bb-830').rails[0]!.segments.length, 1);
    assert.deepEqual(model('bb-830-split').rails[0]!.segments, [
      [1, 25],
      [26, 50],
    ]);
  });

  it('are as large as the real boards: 6.5 by 2.2 inches for the full size', () => {
    const size = boardSize(model('bb-830'));
    assert.ok(near(size.w, 66 * PITCH, 0.01 * 25.4), `${size.w}`);
    assert.ok(near(size.h, 22 * PITCH, 1e-6), `${size.h}`);
  });
});

describe('hole ids', () => {
  const m = model('bb-830');

  it('parse and reject', () => {
    assert.deepEqual(parseHoleId(m, 't/12/e'), { zone: 'terminal', column: 12, row: 'e' });
    assert.deepEqual(parseHoleId(m, 'rp-top/23'), { zone: 'rail', rail: 'rp-top', index: 23 });
    for (const bad of [
      't/0/a',
      't/64/a',
      't/5/k',
      'rp-top/51',
      'rp-top/0',
      'rx/1',
      't/1',
      '',
      't/1.5/a',
    ]) {
      assert.equal(parseHoleId(m, bad), undefined, bad);
    }
    assert.equal(parseHoleId(model('bb-170'), 'rp-top/1'), undefined);
  });

  it('give no position for a hole that does not exist', () => {
    assert.equal(holePosition(m, 't/99/a'), undefined);
  });
});

describe('hole positions', () => {
  const m = model('bb-830');
  const at = (id: string) => holePosition(m, id)!;

  it('put neighbouring columns one pitch apart and rows in a column one pitch apart', () => {
    assert.ok(near(at('t/13/c').x - at('t/12/c').x, PITCH));
    assert.ok(near(at('t/12/b').y - at('t/12/a').y, PITCH));
    assert.ok(near(at('t/12/e').y - at('t/12/d').y, PITCH));
  });

  it('put the centre gap at 0.3 inch between rows e and f, so a DIP straddles it', () => {
    assert.ok(near(at('t/12/f').y - at('t/12/e').y, 3 * PITCH));
    assert.ok(near(at('t/12/f').y - at('t/12/e').y, 7.62));
  });

  it('keep a column on one x for all ten rows', () => {
    const xs = [...m.rowsTop, ...m.rowsBottom].map((r) => at(`t/30/${r}`).x);
    assert.ok(xs.every((x) => x === xs[0]));
  });

  it('print rail holes in groups of five with a pitch between groups', () => {
    assert.ok(near(at('rp-top/2').x - at('rp-top/1').x, PITCH));
    assert.ok(near(at('rp-top/5').x - at('rp-top/4').x, PITCH));
    assert.ok(near(at('rp-top/6').x - at('rp-top/5').x, 2 * PITCH));
    assert.ok(near(at('rp-top/11').x - at('rp-top/10').x, 2 * PITCH));
  });

  it('put the rails outside the strips: positive outermost, on both sides', () => {
    assert.ok(at('rp-top/1').y < at('rn-top/1').y);
    assert.ok(at('rn-top/1').y < at('t/1/a').y);
    assert.ok(at('t/1/j').y < at('rn-bot/1').y);
    assert.ok(at('rn-bot/1').y < at('rp-bot/1').y);
  });

  it('keep every hole inside the outline', () => {
    for (const board of BREADBOARD_MODELS) {
      const size = boardSize(board);
      for (const id of allHoles(board)) {
        const p = holePosition(board, id)!;
        assert.ok(p.x > 0 && p.x < size.w && p.y > 0 && p.y < size.h, `${board.id} ${id}`);
      }
    }
  });
});

describe('nearestHole', () => {
  function rng(seed: number): () => number {
    let s = seed >>> 0;
    return () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  it('finds a hole from its own position, for every hole of every model', () => {
    for (const m of BREADBOARD_MODELS) {
      for (const id of allHoles(m)) {
        const p = holePosition(m, id)!;
        const found = nearestHole(m, p);
        assert.equal(found?.hole, id, `${m.id} ${id}`);
        assert.ok(found!.distance < 1e-9);
      }
    }
  });

  it('agrees with a search of every hole, for random points', () => {
    const next = rng(2026);
    for (const m of BREADBOARD_MODELS) {
      const size = boardSize(m);
      const all = [...allHoles(m)].map((id) => ({ id, p: holePosition(m, id)! }));
      for (let i = 0; i < 400; i += 1) {
        const p = { x: next() * size.w, y: next() * size.h };
        const radius = PITCH / 2;
        let best: { id: string; d: number } | undefined;
        for (const h of all) {
          const d = Math.hypot(h.p.x - p.x, h.p.y - p.y);
          if (d <= radius && (best === undefined || d < best.d)) best = { id: h.id, d };
        }
        const found = nearestHole(m, p, radius);
        assert.equal(found?.hole, best?.id, `${m.id} (${p.x.toFixed(3)}, ${p.y.toFixed(3)})`);
      }
    }
  });

  it('finds nothing in the gap between rail groups, outside the board or beyond the radius', () => {
    const m = model('bb-830');
    const a = holePosition(m, 'rp-top/5')!;
    const b = holePosition(m, 'rp-top/6')!;
    const middle = { x: (a.x + b.x) / 2, y: a.y };
    assert.equal(nearestHole(m, middle, PITCH / 2 - 0.1), undefined);
    assert.equal(nearestHole(m, { x: -50, y: -50 }), undefined);
    const p = holePosition(m, 't/10/c')!;
    assert.equal(
      nearestHole(m, { x: p.x + PITCH * 0.6, y: p.y }, PITCH / 2)?.hole === 't/10/c',
      false,
    );
  });

  it('builds ids the same way it parses them', () => {
    assert.equal(terminalHoleId(3, 'g'), 't/3/g');
    assert.equal(railHoleId('rn-bot', 9), 'rn-bot/9');
  });
});

describe('strips', () => {
  const m = model('bb-830');
  const split = model('bb-830-split');

  it('join a to e of a column and f to j of it, and nothing across the centre gap', () => {
    for (const row of ['a', 'b', 'c', 'd', 'e']) assert.equal(stripOf(m, `t/12/${row}`), 'L12');
    for (const row of ['f', 'g', 'h', 'i', 'j']) assert.equal(stripOf(m, `t/12/${row}`), 'R12');
    assert.notEqual(stripOf(m, 't/12/e'), stripOf(m, 't/12/f'));
    assert.notEqual(stripOf(m, 't/12/a'), stripOf(m, 't/13/a'));
  });

  it('join a whole continuous rail, and the two halves of a split rail only separately', () => {
    assert.equal(stripOf(m, 'rp-top/1'), stripOf(m, 'rp-top/50'));
    assert.equal(stripOf(split, 'rp-top/1'), stripOf(split, 'rp-top/25'));
    assert.equal(stripOf(split, 'rp-top/26'), stripOf(split, 'rp-top/50'));
    assert.notEqual(stripOf(split, 'rp-top/25'), stripOf(split, 'rp-top/26'));
  });

  it('keep the four rails apart, and each rail apart from the strips', () => {
    const rails = ['rp-top', 'rn-top', 'rn-bot', 'rp-bot'].map((r) => stripOf(m, `${r}/10`));
    assert.equal(new Set(rails).size, 4);
    assert.notEqual(stripOf(m, 'rp-top/10'), stripOf(m, 't/10/a'));
  });

  it('give no strip for a hole that does not exist', () => {
    assert.equal(stripOf(m, 't/99/a'), undefined);
  });

  it('list the holes of a strip, and they are the holes that name that strip', () => {
    for (const board of BREADBOARD_MODELS) {
      const seen = new Map<string, string[]>();
      for (const hole of allHoles(board)) {
        const key = stripOf(board, hole)!;
        seen.set(key, [...(seen.get(key) ?? []), hole]);
      }
      for (const [key, holes] of seen)
        assert.deepEqual(stripHoles(board, key), holes, `${board.id} ${key}`);
    }
    assert.equal(stripHoles(m, 'L12').length, 5);
    assert.equal(stripHoles(m, 'rp-top#0').length, 50);
    assert.equal(stripHoles(split, 'rp-top#1').length, 25);
  });

  it('count 126 terminal strips on the full board, and as many in all as the model says', () => {
    const keys = new Set([...allHoles(m)].map((h) => stripOf(m, h)));
    assert.equal(keys.size, 126 + 4);
  });

  it('draw a box around each strip that holds its holes', () => {
    const box = stripBox(m, 'L12')!;
    for (const hole of stripHoles(m, 'L12')) {
      const p = holePosition(m, hole)!;
      assert.ok(p.x > box.x && p.x < box.x + box.w && p.y > box.y && p.y < box.y + box.h);
    }
    assert.equal(stripBox(m, 'L999'), undefined);
  });
});

describe('hole labels', () => {
  const m = model('bb-830');

  it('read the way the board is printed, and parse back', () => {
    assert.equal(holeLabel(m, 't/12/e'), 'e12');
    assert.equal(holeLabel(m, 'rp-top/23'), 'T+23');
    assert.equal(holeLabel(m, 'rn-bot/5'), 'B-5');
    for (const board of BREADBOARD_MODELS) {
      for (const hole of allHoles(board)) {
        assert.equal(parseHoleLabel(board, holeLabel(board, hole)), hole, `${board.id} ${hole}`);
      }
    }
  });

  it('accept capitals and spaces, and refuse what is not a hole of this board', () => {
    assert.equal(parseHoleLabel(m, ' E 12 '), 't/12/e');
    assert.equal(parseHoleLabel(m, 't+3'), 'rp-top/3');
    for (const bad of ['', 'k12', 'a0', 'a64', 'T+51', 'x-3', '12a', 'a']) {
      assert.equal(parseHoleLabel(m, bad), undefined, bad);
    }
    assert.equal(parseHoleLabel(model('bb-170'), 'T+1'), undefined);
    assert.equal(parseHoleLabel(model('bb-170'), 'a18'), undefined);
  });
});

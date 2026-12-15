import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { holeLabel, findBreadboardModel, holePosition } from './breadboard.ts';
import { applyEdit, createBench } from './document.ts';
import type { BenchDocument, Edit, PlacedPart, Wire } from './document.ts';
import { PITCH } from './geometry.ts';
import {
  CAPTURE,
  WIRE_LENGTHS,
  boardToWorld,
  distanceToPolyline,
  holeAt,
  holeWorld,
  isOccupied,
  leadWorld,
  occupiedHoles,
  polylineBounds,
  polylineLength,
  seatPoint,
  seatedPosition,
  trySeat,
  wireLengthFor,
  wirePolyline,
  worldToBoard,
} from './placement.ts';

const NOW = '2026-12-14T00:00:00.000Z';
const bench = (): BenchDocument => createBench('d', 'Test', NOW);

function apply(doc: BenchDocument, edit: Edit): BenchDocument {
  const r = applyEdit(doc, edit);
  assert.equal(r.error, undefined, `${edit.type}: ${r.error}`);
  return r.doc;
}

const near = (a: number, b: number, eps = 1e-6): boolean => Math.abs(a - b) < eps;
const seatingOf = (doc: BenchDocument): PlacedPart['seating'] => doc.parts[0]!.seating;
const model = findBreadboardModel('bb-830')!;

/** The place on the bench where a hole of the first board is. */
const at = (doc: BenchDocument, hole: string) => holeWorld(doc.boards[0]!, hole)!;

describe('the board and the bench', () => {
  it('map points between the board frame and the bench, whatever the board is turned to', () => {
    for (const rotation of [0, 90, 180, 270] as const) {
      const board = { id: 'b', model: 'bb-830', x: 40, y: -20, rotation };
      const local = holePosition(model, 't/12/e')!;
      const world = boardToWorld(board, model, local);
      const back = worldToBoard(board, model, world);
      assert.ok(near(back.x, local.x) && near(back.y, local.y), `${rotation}`);
    }
  });

  it('puts the default board on the half-pitch grid, so holes line up with where things snap', () => {
    const doc = bench();
    for (const hole of ['t/1/a', 't/30/e', 't/63/j', 'rp-top/1', 'rn-bot/50']) {
      const p = at(doc, hole);
      const unit = PITCH / 2;
      assert.ok(near(p.x / unit, Math.round(p.x / unit)), `${hole} x ${p.x}`);
      assert.ok(near(p.y / unit, Math.round(p.y / unit)), `${hole} y ${p.y}`);
    }
  });

  it('gives no place for a hole that does not exist', () => {
    assert.equal(holeWorld(bench().boards[0]!, 't/99/a'), undefined);
    assert.equal(
      holeWorld({ id: 'x', model: 'nope', x: 0, y: 0, rotation: 0 }, 't/1/a'),
      undefined,
    );
  });
});

describe('finding the hole under a point', () => {
  it('finds the hole whose place it is given, on a turned board too', () => {
    let doc = bench();
    for (const turn of [0, 1, 2, 3]) {
      const board = doc.boards[0]!;
      for (const hole of ['t/7/b', 't/40/h', 'rp-bot/17']) {
        const found = holeAt(doc, holeWorld(board, hole)!);
        assert.deepEqual([found?.boardId, found?.hole], ['b1', hole], `turn ${turn} ${hole}`);
      }
      doc = apply(doc, { type: 'rotate', targets: [{ kind: 'board', id: 'b1' }], delta: 90 });
    }
  });

  it('takes the nearer of two boards, and the later one where they overlap', () => {
    let doc = bench();
    doc = apply(doc, { type: 'addBoard', model: 'bb-400', x: 0, y: -200 });
    const onSecond = holeWorld(doc.boards[1]!, 't/5/c')!;
    assert.equal(holeAt(doc, onSecond)?.boardId, 'b2');
    assert.equal(holeAt(doc, { x: 0, y: 300 }), undefined);
  });

  it('finds nothing beyond the radius', () => {
    const doc = bench();
    const p = at(doc, 't/10/c');
    assert.equal(holeAt(doc, { x: p.x + PITCH * 0.45, y: p.y + PITCH * 0.45 }, 1), undefined);
    assert.ok(holeAt(doc, { x: p.x + 0.4, y: p.y }, 1) !== undefined);
  });
});

describe('seating a part', () => {
  const add = (doc: BenchDocument, type: string, x: number, y: number): BenchDocument =>
    apply(doc, { type: 'add', objectType: type, x, y });

  it('takes a resistor dropped near holes, moves it so the leads are exactly in them, and records which', () => {
    let doc = bench();
    const target = at(doc, 't/10/c');
    doc = add(doc, 'resistor', target.x + 0.8 + 2 * PITCH, target.y + 0.8);
    const r = doc.parts[0]!;
    assert.deepEqual(r.seating, { boardId: 'b1', holes: { A: 't/10/c', B: 't/14/c' } });
    const leads = leadWorld(r);
    assert.ok(near(leads['A']!.x, target.x) && near(leads['A']!.y, target.y));
    assert.ok(near(leads['B']!.x, at(doc, 't/14/c').x));
  });

  it('seats a part turned a quarter turn along a column, and in every direction', () => {
    // Stood on end a resistor spans five rows, so it fits only from the first row to the last of a strip.
    const first: Record<number, string> = {
      0: 't/30/b',
      90: 't/30/a',
      180: 't/30/b',
      270: 't/30/e',
    };
    const other: Record<number, string> = {
      0: 't/34/b',
      90: 't/30/e',
      180: 't/26/b',
      270: 't/30/a',
    };
    for (const delta of [0, 90, 180, 270]) {
      let doc = bench();
      doc = add(doc, 'resistor', -400, -300);
      const id = doc.parts[0]!.id;
      doc = apply(doc, { type: 'rotate', targets: [{ kind: 'part', id }], delta });
      doc = apply(doc, { type: 'seatPart', partId: id, boardId: 'b1', hole: first[delta]! });
      assert.deepEqual(
        doc.parts[0]!.seating!.holes,
        { A: first[delta], B: other[delta] },
        `${delta}`,
      );
    }
    // Starting one row lower, the far lead would be in the gap, and the part does not seat.
    let doc = bench();
    doc = add(doc, 'resistor', -400, -300);
    doc = apply(doc, {
      type: 'rotate',
      targets: [{ kind: 'part', id: doc.parts[0]!.id }],
      delta: 90,
    });
    assert.equal(
      applyEdit(doc, { type: 'seatPart', partId: doc.parts[0]!.id, boardId: 'b1', hole: 't/30/b' })
        .error,
      'cannot-seat',
    );
  });

  it('leaves a part on the table when it is not near a board', () => {
    const doc = add(bench(), 'resistor', -400, -300);
    assert.equal(doc.parts[0]!.seating, undefined);
    assert.deepEqual([doc.parts[0]!.x, doc.parts[0]!.y], [-400, -300]);
  });

  it('refuses to seat a part whose leads do not all fall into holes, and says it was over the board', () => {
    let doc = bench();
    // Its first lead is on the last column; the second would be off the end of the board.
    const edge = at(doc, 't/63/c');
    const result = applyEdit(doc, {
      type: 'add',
      objectType: 'resistor',
      x: edge.x + 2 * PITCH,
      y: edge.y,
    });
    assert.equal(result.doc.parts[0]!.seating, undefined);
    assert.deepEqual(result.notices, [{ code: 'not-seated', ref: 'R1' }]);
    doc = result.doc;
    assert.equal(doc.parts.length, 1);
  });

  it('never half seats: no part has some leads in holes and some not', () => {
    for (let i = 0; i < 40; i += 1) {
      let doc = bench();
      doc = apply(doc, { type: 'add', objectType: 'ic-dip14', x: -50 + i * 3.1, y: 20 + i * 0.9 });
      const p = doc.parts[0]!;
      assert.ok(p.seating === undefined || Object.keys(p.seating.holes).length === 14, `step ${i}`);
    }
  });

  it('does not take a hole that has something in it, and says so', () => {
    let doc = bench();
    doc = apply(doc, { type: 'add', objectType: 'resistor', x: 0, y: 0 });
    doc = apply(doc, { type: 'seatPart', partId: doc.parts[0]!.id, boardId: 'b1', hole: 't/10/c' });
    // R2 would share a lead's hole at column 14.
    doc = apply(doc, { type: 'add', objectType: 'resistor', x: 0, y: 0 });
    const refused = applyEdit(doc, {
      type: 'seatPart',
      partId: doc.parts[1]!.id,
      boardId: 'b1',
      hole: 't/14/c',
    });
    assert.equal(refused.error, 'cannot-seat');
    // A neighbouring hole of the same strip is free, and takes it.
    const ok = applyEdit(doc, {
      type: 'seatPart',
      partId: doc.parts[1]!.id,
      boardId: 'b1',
      hole: 't/14/d',
    });
    assert.equal(ok.error, undefined);
    assert.ok(isOccupied(occupiedHoles(ok.doc), 'b1', 't/14/c'));
    assert.ok(isOccupied(occupiedHoles(ok.doc), 'b1', 't/14/d'));
    assert.ok(!isOccupied(occupiedHoles(ok.doc), 'b1', 't/15/d'));
  });

  it('puts a DIP across the gap, pin 1 at the notch end, and takes only one place for it', () => {
    let doc = bench();
    doc = add(doc, 'ic-dip8', -400, -300);
    doc = apply(doc, { type: 'seatPart', partId: doc.parts[0]!.id, boardId: 'b1', hole: 't/20/f' });
    assert.equal(doc.parts[0]!.seating!.holes['1'], 't/20/f');
    assert.equal(doc.parts[0]!.seating!.holes['8'], 't/20/e');
    // Pin 1 on row e would put the top row off row a (rows a to e are above it): it still fits, on rows b and e? no.
    const wrong = applyEdit(doc, {
      type: 'seatPart',
      partId: doc.parts[0]!.id,
      boardId: 'b1',
      hole: 'rp-top/5',
    });
    assert.equal(wrong.error, 'cannot-seat');
  });

  it('refuses to seat what has no leads for a board', () => {
    let doc = bench();
    doc = add(doc, 'psu', -400, -250);
    const id = doc.instruments[0]!.id;
    assert.equal(
      applyEdit(doc, { type: 'seatPart', partId: id, boardId: 'b1', hole: 't/1/a' }).error,
      'unknown-object',
    );
    doc = add(doc, 'battery-9v', -300, -250);
    const battery = doc.parts[0]!;
    assert.equal(
      applyEdit(doc, { type: 'seatPart', partId: battery.id, boardId: 'b1', hole: 't/1/a' }).error,
      'not-seatable',
    );
    assert.equal(
      applyEdit(doc, { type: 'seatPart', partId: battery.id, boardId: 'zz', hole: 't/1/a' }).error,
      'unknown-object',
    );
    const res = trySeat(doc, battery);
    assert.deepEqual([res.seated, res.blocked], [false, false]);
  });

  it('takes a part out of the holes when it is moved off, and into others when moved onto them', () => {
    let doc = bench();
    doc = add(doc, 'resistor', -400, -300);
    const ref = { kind: 'part' as const, id: doc.parts[0]!.id };
    doc = apply(doc, { type: 'seatPart', partId: ref.id, boardId: 'b1', hole: 't/10/c' });
    doc = apply(doc, { type: 'move', targets: [ref], dx: 0, dy: -200 });
    assert.equal(doc.parts[0]!.seating, undefined);
    doc = apply(doc, { type: 'move', targets: [ref], dx: 0, dy: 200 });
    assert.ok(doc.parts[0]!.seating !== undefined, 'it is back over the same holes');
    doc = apply(doc, { type: 'move', targets: [ref], dx: 2 * PITCH, dy: 0 });
    assert.equal(seatingOf(doc)?.holes['A'], 't/12/c');
  });

  it('works out where a seated part sits from its holes', () => {
    let doc = bench();
    doc = add(doc, 'led', -400, -300);
    doc = apply(doc, { type: 'seatPart', partId: doc.parts[0]!.id, boardId: 'b1', hole: 't/9/c' });
    const p = doc.parts[0] as PlacedPart;
    const computed = seatedPosition(doc, p)!;
    assert.ok(near(computed.x, p.x) && near(computed.y, p.y));
    assert.equal(seatedPosition(doc, { ...p, seating: undefined } as PlacedPart), undefined);
  });

  it('keeps the capture radius larger than a hole and smaller than two', () => {
    assert.ok(CAPTURE > PITCH / 2 && CAPTURE < 2 * PITCH);
  });
});

describe('a board and what is in it', () => {
  function withParts(): BenchDocument {
    let doc = bench();
    doc = apply(doc, { type: 'add', objectType: 'resistor', x: -400, y: -300 });
    doc = apply(doc, { type: 'seatPart', partId: 'p1', boardId: 'b1', hole: 't/10/c' });
    doc = apply(doc, {
      type: 'addWire',
      a: { kind: 'hole', boardId: 'b1', hole: 't/20/a' },
      b: { kind: 'hole', boardId: 'b1', hole: 't/30/a' },
      colour: 'red',
      route: [{ x: 0, y: 10 }],
    });
    return doc;
  }

  it('carries the parts seated in it, and the bends of its wires, when it moves', () => {
    const doc = apply(withParts(), {
      type: 'move',
      targets: [{ kind: 'board', id: 'b1' }],
      dx: 30,
      dy: 20,
    });
    const p = doc.parts[0]!;
    assert.deepEqual(p.seating!.holes, { A: 't/10/c', B: 't/14/c' });
    const leads = leadWorld(p);
    const target = holeWorld(doc.boards[0]!, 't/10/c')!;
    assert.ok(near(leads['A']!.x, target.x) && near(leads['A']!.y, target.y));
    assert.deepEqual(doc.wires[0]!.route, [{ x: 30, y: 30 }]);
  });

  it('carries them round when it is turned, with the part turned too', () => {
    const before = withParts();
    const doc = apply(before, {
      type: 'rotate',
      targets: [{ kind: 'board', id: 'b1' }],
      delta: 90,
    });
    const p = doc.parts[0]!;
    assert.equal(p.rotation, 90);
    assert.deepEqual(p.seating!.holes, { A: 't/10/c', B: 't/14/c' });
    const leads = leadWorld(p);
    for (const t of ['A', 'B'] as const) {
      const hole: string = p.seating!.holes[t]!;
      const where = holeWorld(doc.boards[0]!, hole)!;
      assert.ok(near(leads[t]!.x, where.x) && near(leads[t]!.y, where.y), t);
    }
  });

  it('moves with the part when both are selected, and stays seated', () => {
    const doc = apply(withParts(), {
      type: 'move',
      targets: [
        { kind: 'board', id: 'b1' },
        { kind: 'part', id: 'p1' },
      ],
      dx: 12.7,
      dy: 5.08,
    });
    assert.deepEqual(doc.parts[0]!.seating!.holes, { A: 't/10/c', B: 't/14/c' });
  });

  it('lets parts and wires go when the board is deleted: the parts stay, the wire ends hang free', () => {
    const doc = apply(withParts(), { type: 'delete', targets: [{ kind: 'board', id: 'b1' }] });
    assert.equal(doc.boards.length, 0);
    assert.equal(doc.parts[0]!.seating, undefined);
    assert.equal(doc.wires.length, 1);
    assert.deepEqual([doc.wires[0]!.a.kind, doc.wires[0]!.b.kind], ['free', 'free']);
  });

  it('changes model only when everything seated in it still has its hole', () => {
    const doc = withParts();
    assert.equal(
      applyEdit(doc, { type: 'setBoardModel', id: 'b1', model: 'bb-830-split' }).error,
      undefined,
    );
    const tight = apply(doc, {
      type: 'addWire',
      a: { kind: 'hole', boardId: 'b1', hole: 't/50/a' },
      b: { kind: 'hole', boardId: 'b1', hole: 't/60/a' },
      colour: 'blue',
    });
    assert.equal(
      applyEdit(tight, { type: 'setBoardModel', id: 'b1', model: 'bb-170' }).error,
      'board-in-use',
    );
    assert.equal(
      applyEdit(doc, { type: 'setBoardModel', id: 'b1', model: 'bb-400' }).error,
      undefined,
    );
  });
});

describe('wires', () => {
  const hole = (h: string, boardId = 'b1') => ({ kind: 'hole' as const, boardId, hole: h });

  function wired(route: { x: number; y: number }[] = []): { doc: BenchDocument; wire: Wire } {
    const doc = apply(bench(), {
      type: 'addWire',
      a: hole('t/10/a'),
      b: hole('t/30/a'),
      colour: 'green',
      route,
    });
    return { doc, wire: doc.wires[0]! };
  }

  it('run between the holes they are seated in, and bow up when they have no bends', () => {
    const { doc, wire } = wired();
    const line = wirePolyline(doc, wire);
    assert.deepEqual(line[0], at(doc, 't/10/a'));
    assert.deepEqual(line.at(-1), at(doc, 't/30/a'));
    // The arc rises above the line between the ends.
    const mid = line[Math.floor(line.length / 2)]!;
    assert.ok(mid.y < at(doc, 't/10/a').y - 1);
    assert.ok(polylineLength(line) > Math.hypot(20 * PITCH, 0));
  });

  it('go through their bends when they have some', () => {
    const { doc, wire } = wired([{ x: 0, y: -10 }]);
    const line = wirePolyline(doc, wire);
    assert.equal(line.length, 3);
    assert.deepEqual(line[1], { x: 0, y: -10 });
  });

  it('are taken from the smallest length in the tray that reaches', () => {
    assert.deepEqual([...WIRE_LENGTHS], [50, 100, 150, 200, 300]);
    assert.equal(wireLengthFor(42), 50);
    assert.equal(wireLengthFor(50), 50);
    assert.equal(wireLengthFor(50.1), 100);
    assert.equal(wireLengthFor(301), undefined);
    const { wire } = wired();
    assert.equal(wire.length, 100, 'about 51 mm of wire, more with the arc');
  });

  it('are refused when no wire in the tray is long enough', () => {
    let doc = apply(bench(), { type: 'addBoard', model: 'bb-830', x: 0, y: -300 });
    const far = applyEdit(doc, {
      type: 'addWire',
      a: hole('t/1/a', 'b1'),
      b: hole('t/1/a', 'b2'),
      colour: 'red',
      route: [
        { x: 300, y: 0 },
        { x: -300, y: 0 },
      ],
    });
    assert.equal(far.error, 'wire-too-long');
    doc = far.doc;
    assert.equal(doc.wires.length, 0);
  });

  it('are refused for a hole that is taken, a hole that does not exist, the same hole twice, or two loose ends', () => {
    const { doc } = wired();
    const e = (a: Wire['a'], b: Wire['b']): string | undefined =>
      applyEdit(doc, { type: 'addWire', a, b, colour: 'red' }).error;
    assert.equal(e(hole('t/10/a'), hole('t/40/a')), 'hole-occupied');
    assert.equal(e(hole('t/10/b'), hole('t/99/a')), 'bad-seat');
    assert.equal(e(hole('t/10/b'), hole('t/10/b')), 'same-hole');
    assert.equal(e({ kind: 'free', x: 0, y: 0 }, { kind: 'free', x: 5, y: 5 }), 'bad-seat');
    assert.equal(e(hole('t/10/b', 'zz'), hole('t/40/a')), 'bad-seat');
    assert.equal(e({ kind: 'jack', instrumentId: 'i1', jack: 'POS' }, hole('t/40/a')), 'bad-seat');
    assert.equal(e(hole('t/10/b'), { kind: 'free', x: 1, y: 2 }), undefined);
  });

  it('can have an end moved to another hole, or let go', () => {
    const { doc, wire } = wired();
    const moved = apply(doc, { type: 'moveWireEnd', id: wire.id, end: 'b', to: hole('t/35/a') });
    assert.deepEqual(moved.wires[0]!.b, hole('t/35/a'));
    const loose = apply(moved, {
      type: 'moveWireEnd',
      id: wire.id,
      end: 'a',
      to: { kind: 'free', x: 10, y: 10 },
    });
    assert.equal(loose.wires[0]!.a.kind, 'free');
    assert.equal(
      applyEdit(loose, {
        type: 'moveWireEnd',
        id: wire.id,
        end: 'b',
        to: { kind: 'free', x: 0, y: 0 },
      }).error,
      'bad-seat',
    );
    assert.equal(
      applyEdit(moved, { type: 'moveWireEnd', id: wire.id, end: 'a', to: hole('t/35/a') }).error,
      'same-hole',
    );
    assert.equal(
      applyEdit(moved, { type: 'moveWireEnd', id: 'w9', end: 'a', to: hole('t/1/a') }).error,
      'unknown-object',
    );
    // The hole the end itself is leaving does not count as taken.
    assert.equal(
      applyEdit(doc, { type: 'moveWireEnd', id: wire.id, end: 'a', to: hole('t/10/a') }).error,
      undefined,
    );
  });

  it('have a colour that can be changed to one of six', () => {
    const { doc, wire } = wired();
    assert.equal(
      apply(doc, { type: 'setWireColour', id: wire.id, colour: 'black' }).wires[0]!.colour,
      'black',
    );
    assert.equal(
      applyEdit(doc, { type: 'setWireColour', id: wire.id, colour: 'pink' as never }).error,
      'bad-value',
    );
    assert.equal(
      applyEdit(doc, { type: 'setWireColour', id: 'w9', colour: 'red' }).error,
      'unknown-object',
    );
  });

  it('are deleted by themselves, and never move when only they are told to', () => {
    const { doc, wire } = wired();
    const unchanged = apply(doc, {
      type: 'move',
      targets: [{ kind: 'wire', id: wire.id }],
      dx: 50,
      dy: 50,
    });
    assert.deepEqual(unchanged.wires, doc.wires);
    assert.equal(
      apply(doc, { type: 'delete', targets: [{ kind: 'wire', id: wire.id }] }).wires.length,
      0,
    );
  });

  it('have an end, wherever the seat is, that can be asked for', () => {
    let doc = bench();
    doc = apply(doc, { type: 'add', objectType: 'psu', x: -400, y: -250 });
    const jack = seatPoint(doc, { kind: 'jack', instrumentId: 'i1', jack: 'POS' })!;
    assert.ok(near(jack.x, -400 + 70) && near(jack.y, -250 + 35));
    assert.equal(seatPoint(doc, { kind: 'jack', instrumentId: 'i9', jack: 'POS' }), undefined);
    doc = apply(doc, { type: 'add', objectType: 'resistor', x: -300, y: -250 });
    assert.deepEqual(
      seatPoint(doc, { kind: 'terminal', partId: 'p1', terminal: 'A' }),
      leadWorld(doc.parts[0]!)['A'],
    );
    assert.equal(seatPoint(doc, { kind: 'terminal', partId: 'p9', terminal: 'A' }), undefined);
    assert.deepEqual(seatPoint(doc, { kind: 'free', x: 3, y: 4 }), { x: 3, y: 4 });
    assert.equal(seatPoint(doc, { kind: 'hole', boardId: 'zz', hole: 't/1/a' }), undefined);
  });
});

describe('lines', () => {
  it('measure the distance to the nearest point of the line', () => {
    const line = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ];
    assert.equal(distanceToPolyline(line, { x: 5, y: 3 }), 3);
    assert.equal(distanceToPolyline(line, { x: 13, y: 5 }), 3);
    assert.equal(distanceToPolyline(line, { x: -4, y: 0 }), 4);
    assert.equal(
      distanceToPolyline(
        [
          { x: 1, y: 1 },
          { x: 1, y: 1 },
        ],
        { x: 4, y: 5 },
      ),
      5,
    );
    assert.equal(distanceToPolyline([], { x: 0, y: 0 }), Infinity);
  });

  it('measure their length and their box', () => {
    const line = [
      { x: 0, y: 0 },
      { x: 3, y: 4 },
      { x: 3, y: 10 },
    ];
    assert.equal(polylineLength(line), 11);
    assert.deepEqual(polylineBounds(line), { x: 0, y: 0, w: 3, h: 10 });
    assert.equal(polylineBounds([]), undefined);
    assert.equal(
      wirePolyline(bench(), {
        id: 'w',
        kind: 'mm',
        colour: 'red',
        length: 50,
        a: { kind: 'hole', boardId: 'zz', hole: 'x' },
        b: { kind: 'free', x: 0, y: 0 },
        route: [],
      }).length,
      0,
    );
  });

  it('read a hole the way the board is printed, for a hole on a wire seat', () => {
    assert.equal(holeLabel(model, 't/10/a'), 'a10');
  });
});

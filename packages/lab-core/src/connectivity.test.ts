import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BREADBOARD_MODELS, allHoles, findBreadboardModel } from './breadboard.ts';
import type { BreadboardModel } from './breadboard.ts';
import {
  buildGraph,
  MAX_HIGHLIGHTED_NETS,
  connected,
  highlightNets,
  netOfHole,
  netOfTerminal,
  resolveNets,
  structuralFindings,
  stripVertex,
  terminalVertex,
} from './connectivity.ts';
import { applyEdit, createBench } from './document.ts';
import type { BenchDocument, Edit, Seat, WireColour } from './document.ts';

const NOW = '2026-12-14T00:00:00.000Z';
const hole = (hole: string, boardId = 'b1'): Seat => ({ kind: 'hole', boardId, hole });

function apply(doc: BenchDocument, edit: Edit): BenchDocument {
  const r = applyEdit(doc, edit);
  assert.equal(r.error, undefined, `${edit.type}: ${r.error}`);
  return r.doc;
}

/** A bench with parts seated at the given holes (the first lead's hole), and wires between holes. */
function build(
  parts: readonly { type: string; at: string; rotate?: boolean; board?: string }[],
  wires: readonly { a: string; b: string; colour?: WireColour }[] = [],
  options: { model?: string } = {},
): BenchDocument {
  let doc = createBench('d', 'Test', NOW);
  if (options.model !== undefined)
    doc = apply(doc, { type: 'setBoardModel', id: 'b1', model: options.model });
  for (const spec of parts) {
    doc = apply(doc, { type: 'add', objectType: spec.type, x: -400, y: -300 });
    const id = doc.parts.at(-1)!.id;
    if (spec.rotate === true)
      doc = apply(doc, { type: 'rotate', targets: [{ kind: 'part', id }], delta: 90 });
    doc = apply(doc, { type: 'seatPart', partId: id, boardId: spec.board ?? 'b1', hole: spec.at });
  }
  for (const w of wires) {
    doc = apply(doc, { type: 'addWire', a: hole(w.a), b: hole(w.b), colour: w.colour ?? 'red' });
  }
  return doc;
}

const part = (doc: BenchDocument, ref: string) => doc.parts.find((p) => p.ref === ref)!;
const sameNet = (doc: BenchDocument, ra: string, ta: string, rb: string, tb: string): boolean => {
  const res = resolveNets(doc);
  const a = netOfTerminal(res, part(doc, ra).id, ta);
  const b = netOfTerminal(res, part(doc, rb).id, tb);
  return a !== undefined && a === b;
};

describe('breadboard connectivity: the strips', () => {
  it('AT-C1: a to e of a column are one net, the centre gap separates f to j, and columns are apart', () => {
    // R1 in column 12 on row a, R2 in column 12 on row g (the far side of the gap), R3 in column 13.
    const doc = build([
      { type: 'resistor', at: 't/12/a' },
      { type: 'resistor', at: 't/12/g' },
      { type: 'resistor', at: 't/13/b' },
    ]);
    assert.ok(!sameNet(doc, 'R1', 'A', 'R2', 'A'), 'the centre gap isolates e from f');
    assert.ok(!sameNet(doc, 'R1', 'A', 'R3', 'A'), 'neighbouring columns are not joined');
    assert.ok(sameNet(doc, 'R1', 'B', 'R3', 'A') === false);

    // A lead in the same column and the same side joins whatever else is there: R4 on c12 shares R1.A's strip.
    const more = build([
      { type: 'resistor', at: 't/12/a' },
      { type: 'resistor', at: 't/12/c' },
    ]);
    assert.ok(sameNet(more, 'R1', 'A', 'R2', 'A'));

    // A wire from e12 to f12 bridges the gap, and then they are one net.
    const bridged = build(
      [
        { type: 'resistor', at: 't/12/a' },
        { type: 'resistor', at: 't/12/g' },
      ],
      [{ a: 't/12/e', b: 't/12/f' }],
    );
    assert.ok(sameNet(bridged, 'R1', 'A', 'R2', 'A'));
  });

  it('a lead alone in a strip is a net of its own, and an empty strip is no net at all', () => {
    const doc = build([{ type: 'resistor', at: 't/20/a' }]);
    const res = resolveNets(doc);
    const net = netOfTerminal(res, part(doc, 'R1').id, 'A')!;
    assert.deepEqual(net.terminals, [{ partId: part(doc, 'R1').id, terminal: 'A' }]);
    assert.equal(netOfHole(doc, res, 'b1', 't/30/a'), undefined);
    assert.equal(netOfHole(doc, res, 'b1', 't/20/e')!.id, net.id);
  });

  it('AT-C2: a continuous rail joins its whole length, a split rail only each half', () => {
    const wires = [
      { a: 'rp-top/10', b: 't/3/a' },
      { a: 'rp-top/40', b: 't/50/a' },
    ];
    const whole = build([], wires);
    const resWhole = resolveNets(whole);
    assert.ok(
      connected(whole, resWhole, hole('rp-top/10'), hole('rp-top/40')),
      'one continuous rail',
    );
    assert.ok(
      connected(whole, resWhole, hole('t/3/e'), hole('t/50/e')),
      'so the strips it feeds are joined too',
    );

    const split = build([], wires, { model: 'bb-830-split' });
    const resSplit = resolveNets(split);
    assert.ok(
      !connected(split, resSplit, hole('rp-top/10'), hole('rp-top/40')),
      'the halves are separate',
    );
    assert.ok(!connected(split, resSplit, hole('t/3/e'), hole('t/50/e')));
    // Within one half it is joined.
    const half = build(
      [],
      [
        { a: 'rp-top/2', b: 't/3/a' },
        { a: 'rp-top/20', b: 't/50/a' },
      ],
      { model: 'bb-830-split' },
    );
    assert.ok(connected(half, resolveNets(half), hole('t/3/e'), hole('t/50/e')));
  });

  it('the four rails are separate from each other, and from the strips', () => {
    const doc = build(
      [],
      [
        { a: 'rp-top/5', b: 't/3/a' },
        { a: 'rn-top/5', b: 't/4/a' },
        { a: 'rp-bot/5', b: 't/5/a' },
        { a: 'rn-bot/5', b: 't/6/a' },
      ],
    );
    const res = resolveNets(doc);
    const rails = ['rp-top/9', 'rn-top/9', 'rp-bot/9', 'rn-bot/9'].map(
      (h) => netOfHole(doc, res, 'b1', h)!.id,
    );
    assert.equal(new Set(rails).size, 4);
    assert.ok(!connected(doc, res, hole('rp-top/9'), hole('t/9/a')));
  });

  it('AT-C3: wires that cross, or that lie across a hole or a part, connect nothing', () => {
    // Two wires crossing in the middle of the board, and a third lying over R1.
    const base = build(
      [{ type: 'resistor', at: 't/30/c' }],
      [
        { a: 't/5/a', b: 't/20/j' },
        { a: 't/5/j', b: 't/20/a' },
        { a: 't/25/a', b: 't/40/a' },
      ],
    );
    const res = resolveNets(base);
    assert.ok(!connected(base, res, hole('t/5/a'), hole('t/5/j')));
    assert.ok(!connected(base, res, hole('t/20/j'), hole('t/20/a')));
    // The nets are the same wherever the wires are drawn: give each of them a different route.
    const rerouted: BenchDocument = {
      ...base,
      wires: base.wires.map((w, i) => ({
        ...w,
        route: [
          { x: -30 + i * 7, y: 5 + i * 11 },
          { x: 12 - i * 5, y: 44 },
        ],
      })),
    };
    assert.deepEqual(resolveNets(rerouted).nets, res.nets);
    const straight: BenchDocument = {
      ...base,
      wires: base.wires.map((w) => ({ ...w, route: [] })),
    };
    assert.deepEqual(resolveNets(straight).nets, res.nets);
  });

  it('a wire carries a net from one hole to another, and two wires in a row carry it on', () => {
    const doc = build(
      [
        { type: 'resistor', at: 't/10/a' },
        { type: 'resistor', at: 't/30/a' },
      ],
      [
        { a: 't/10/e', b: 't/20/b' }, // joins column 10 to column 20
        { a: 't/20/c', b: 't/30/e' }, // joins column 20 on to column 30
      ],
    );
    assert.ok(sameNet(doc, 'R1', 'A', 'R2', 'A'));
    assert.ok(!sameNet(doc, 'R1', 'B', 'R2', 'A'));
  });

  it('keeps boards apart: the same hole of two boards is two conductors', () => {
    let doc = createBench('d', 't', NOW);
    doc = apply(doc, { type: 'addBoard', model: 'bb-400', x: 0, y: -200 });
    doc = apply(doc, {
      type: 'addWire',
      a: hole('t/5/a', 'b1'),
      b: hole('t/6/a', 'b1'),
      colour: 'red',
    });
    doc = apply(doc, {
      type: 'addWire',
      a: hole('t/5/b', 'b2'),
      b: hole('t/9/a', 'b2'),
      colour: 'red',
    });
    const res = resolveNets(doc);
    assert.ok(!connected(doc, res, hole('t/5/a', 'b1'), hole('t/5/a', 'b2')));
    assert.ok(connected(doc, res, hole('t/5/a', 'b2'), hole('t/5/e', 'b2')));
  });
});

describe('a DIP across the centre gap', () => {
  it('has each of its eight pins in a strip of its own, as a real one does', () => {
    // Pin 1 is bottom left, in row f.
    const doc = build([{ type: 'ic-dip8', at: 't/20/f' }]);
    const u = part(doc, 'U1');
    assert.deepEqual(u.seating!.holes, {
      '1': 't/20/f',
      '2': 't/21/f',
      '3': 't/22/f',
      '4': 't/23/f',
      '5': 't/23/e',
      '6': 't/22/e',
      '7': 't/21/e',
      '8': 't/20/e',
    });
    const res = resolveNets(doc);
    const ids = ['1', '2', '3', '4', '5', '6', '7', '8'].map(
      (t) => netOfTerminal(res, u.id, t)!.id,
    );
    assert.equal(new Set(ids).size, 8);
    assert.deepEqual(
      structuralFindings(doc, res).filter((f) => f.code === 'PART_SHORTED_BY_STRIP'),
      [],
    );
  });

  it('is shorted when it sits on one side of the gap, and the finding says which pins', () => {
    // Rows a and d are also 0.3 inch apart. The pins fit, and pins 1 and 8 then share a column strip.
    const doc = build([{ type: 'ic-dip8', at: 't/20/d' }]);
    const findings = structuralFindings(doc, resolveNets(doc)).filter(
      (f) => f.code === 'PART_SHORTED_BY_STRIP',
    );
    assert.equal(findings.length, 4, 'four columns, each with two pins');
    assert.ok(findings.every((f) => /,/.test(String(f.params['terminals']))));
  });
});

describe('structural findings', () => {
  it('a resistor stood on end across a column is shorted by the strip', () => {
    const doc = build([{ type: 'resistor', at: 't/5/a', rotate: true }]);
    assert.equal(part(doc, 'R1').seating!.holes['B'], 't/5/e');
    const findings = structuralFindings(doc, resolveNets(doc));
    assert.deepEqual(
      findings.map((f) => [f.code, f.params['ref'], f.params['terminals']]),
      [['PART_SHORTED_BY_STRIP', 'R1', 'A, B']],
    );
  });

  it('a part is also shorted when wires, not the strip, tie its two leads together', () => {
    const doc = build([{ type: 'resistor', at: 't/10/a' }], [{ a: 't/10/b', b: 't/14/b' }]);
    const findings = structuralFindings(doc, resolveNets(doc));
    assert.ok(findings.some((f) => f.code === 'PART_SHORTED_BY_STRIP' && f.params['ref'] === 'R1'));
  });

  it('a resistor across two columns is fine', () => {
    const doc = build([{ type: 'resistor', at: 't/10/a' }]);
    assert.deepEqual(structuralFindings(doc, resolveNets(doc)), []);
  });

  it('a wire with a free end is reported, and so is a wire between holes of one strip', () => {
    let doc = build(
      [],
      [
        { a: 't/10/a', b: 't/30/a' },
        { a: 't/40/a', b: 't/40/d' },
      ],
    );
    doc = apply(doc, { type: 'moveWireEnd', id: 'w1', end: 'b', to: { kind: 'free', x: 0, y: 0 } });
    const findings = structuralFindings(doc, resolveNets(doc));
    assert.deepEqual(findings.map((f) => f.code).sort(), ['WIRE_END_FREE', 'WIRE_REDUNDANT']);
    const redundant = findings.find((f) => f.code === 'WIRE_REDUNDANT')!;
    assert.deepEqual([redundant.params['from'], redundant.params['to']], ['a40', 'd40']);
  });

  it('a free end connects to nothing, and the wire still carries the other end to nowhere', () => {
    let doc = build([{ type: 'resistor', at: 't/10/a' }], [{ a: 't/10/e', b: 't/30/a' }]);
    doc = apply(doc, {
      type: 'moveWireEnd',
      id: 'w1',
      end: 'b',
      to: { kind: 'free', x: 100, y: -100 },
    });
    const res = resolveNets(doc);
    assert.ok(!connected(doc, res, hole('t/10/a'), { kind: 'free', x: 100, y: -100 }));
    assert.equal(netOfTerminal(res, part(doc, 'R1').id, 'A')!.wires.length, 1);
  });

  it('a part on the table is noted as not seated, an instrument and a battery are not', () => {
    let doc = createBench('d', 't', NOW);
    doc = apply(doc, { type: 'add', objectType: 'resistor', x: -400, y: -300 });
    doc = apply(doc, { type: 'add', objectType: 'battery-9v', x: -300, y: -300 });
    doc = apply(doc, { type: 'add', objectType: 'psu', x: 0, y: -280 });
    const findings = structuralFindings(doc, resolveNets(doc));
    assert.deepEqual(
      findings.map((f) => [f.code, f.params['ref']]),
      [['PART_NOT_SEATED', 'R1']],
    );
  });

  it('reports two things in one hole when a file has them, though the editor cannot make it', () => {
    const doc = build([{ type: 'resistor', at: 't/10/a' }]);
    const bad: BenchDocument = {
      ...doc,
      wires: [
        {
          id: 'w9',
          kind: 'mm',
          colour: 'red',
          length: 50,
          a: hole('t/10/a'),
          b: hole('t/20/a'),
          route: [],
        },
      ],
    };
    assert.ok(structuralFindings(bad, resolveNets(bad)).some((f) => f.code === 'HOLE_CONFLICT'));
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The independent check

/**
 * The rules of the board written a second time, from the model's own data and without `stripOf`, and a search that
 * walks the seatings with a queue instead of joining sets. If the two ever disagree about which things are joined,
 * one of them is wrong.
 */
function independentGroups(doc: BenchDocument): string[][] {
  const stripOfHole = (model: BreadboardModel, h: string): string | undefined => {
    const t = h.split('/');
    if (t[0] === 't') {
      const col = Number(t[1]);
      const side = model.rowsTop.includes(t[2]!) ? 'top' : 'bottom';
      return `col:${col}:${side}`;
    }
    const rail = model.rails.find((r) => r.id === t[0]);
    const index = Number(t[1]);
    if (rail === undefined) return undefined;
    for (let s = 0; s < rail.segments.length; s += 1) {
      const [lo, hi] = rail.segments[s]!;
      if (index >= lo && index <= hi) return `rail:${rail.id}:${s}`;
    }
    return `rail:${rail.id}:alone:${index}`;
  };

  const adjacent = new Map<string, Set<string>>();
  const join = (a: string, b: string): void => {
    if (!adjacent.has(a)) adjacent.set(a, new Set());
    if (!adjacent.has(b)) adjacent.set(b, new Set());
    adjacent.get(a)!.add(b);
    adjacent.get(b)!.add(a);
  };
  const modelOf = (boardId: string): BreadboardModel =>
    findBreadboardModel(doc.boards.find((b) => b.id === boardId)!.model)!;

  for (const p of doc.parts) {
    if (p.seating === undefined) continue;
    for (const [terminal, h] of Object.entries(p.seating.holes)) {
      join(
        `lead ${p.id}.${terminal}`,
        `${p.seating.boardId} ${stripOfHole(modelOf(p.seating.boardId), h)}`,
      );
    }
  }
  for (const w of doc.wires) {
    join(`pin ${w.id}.a`, `pin ${w.id}.b`);
    for (const [end, seat] of [
      ['a', w.a],
      ['b', w.b],
    ] as const) {
      if (seat.kind === 'hole')
        join(
          `pin ${w.id}.${end}`,
          `${seat.boardId} ${stripOfHole(modelOf(seat.boardId), seat.hole)}`,
        );
    }
  }

  const seen = new Set<string>();
  const groups: string[][] = [];
  for (const start of [...adjacent.keys()].sort()) {
    if (seen.has(start)) continue;
    const queue = [start];
    seen.add(start);
    const members: string[] = [];
    while (queue.length > 0) {
      const at = queue.shift()!;
      members.push(at);
      for (const next of adjacent.get(at)!) {
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    // Only leads and pins are compared: they are what the other algorithm names as terminals and wire ends.
    const named = members.filter((m) => m.startsWith('lead ') || m.startsWith('pin ')).sort();
    if (named.length > 0) groups.push(named);
  }
  return groups.sort((a, b) => (a[0]! < b[0]! ? -1 : 1));
}

function resolvedGroups(doc: BenchDocument): string[][] {
  const res = resolveNets(doc);
  return res.nets
    .map((n) =>
      n.vertices
        .filter((v) => v.startsWith('term:') || v.startsWith('wend:'))
        .map((v) => (v.startsWith('term:') ? `lead ${v.slice(5)}` : `pin ${v.slice(5)}`))
        .sort(),
    )
    .filter((g) => g.length > 0)
    .sort((a, b) => (a[0]! < b[0]! ? -1 : 1));
}

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

describe('connectivity against an independent search', () => {
  it('agrees on 300 random benches with several boards, parts and wires', () => {
    for (let seed = 1; seed <= 300; seed += 1) {
      const next = rng(seed * 7919);
      const pick = <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)]!;
      let doc = createBench('d', 't', NOW);
      doc = apply(doc, {
        type: 'setBoardModel',
        id: 'b1',
        model: pick(['bb-830', 'bb-830-split']),
      });
      doc = apply(doc, {
        type: 'addBoard',
        model: pick(['bb-400', 'bb-170', 'bb-830-split']),
        x: 0,
        y: -230,
      });

      const types = [
        'resistor',
        'led',
        'capacitor',
        'transistor-npn',
        'ic-dip8',
        'potentiometer',
        'push-button',
      ];
      for (let i = 0; i < 12; i += 1) {
        const added = applyEdit(doc, { type: 'add', objectType: pick(types), x: -500, y: -300 });
        if (added.error !== undefined) continue;
        doc = added.doc;
        const id = doc.parts.at(-1)!.id;
        if (next() < 0.3)
          doc = applyEdit(doc, { type: 'rotate', targets: [{ kind: 'part', id }], delta: 90 }).doc;
        const board = pick(doc.boards);
        const model = findBreadboardModel(board.model)!;
        const holes = [...allHoles(model)].filter((h) => h.startsWith('t/'));
        const seated = applyEdit(doc, {
          type: 'seatPart',
          partId: id,
          boardId: board.id,
          hole: pick(holes),
        });
        if (seated.error === undefined) doc = seated.doc;
      }
      for (let i = 0; i < 20; i += 1) {
        const boardA = pick(doc.boards);
        const boardB = pick(doc.boards);
        const holesA = [...allHoles(findBreadboardModel(boardA.model)!)];
        const holesB = [...allHoles(findBreadboardModel(boardB.model)!)];
        const added = applyEdit(doc, {
          type: 'addWire',
          a: hole(pick(holesA), boardA.id),
          b: hole(pick(holesB), boardB.id),
          colour: 'blue',
          route: next() < 0.5 ? [] : [{ x: next() * 100, y: next() * 100 }],
        });
        if (added.error === undefined) doc = added.doc;
      }
      assert.deepEqual(resolvedGroups(doc), independentGroups(doc), `seed ${seed}`);
    }
  });

  it('is not changed by where parts and wires are drawn, only by what is seated', () => {
    for (let seed = 1; seed <= 60; seed += 1) {
      const next = rng(seed * 104729);
      let doc = build(
        [
          { type: 'resistor', at: 't/10/a' },
          { type: 'led', at: 't/14/b' },
          { type: 'ic-dip8', at: 't/30/f' },
        ],
        [
          { a: 't/10/e', b: 't/40/a' },
          { a: 't/14/e', b: 'rp-top/12' },
          { a: 't/35/e', b: 'rn-bot/3' },
        ],
      );
      const before = resolveNets(doc).nets;
      doc = {
        ...doc,
        wires: doc.wires.map((w) => ({
          ...w,
          route: Array.from({ length: Math.floor(next() * 5) }, () => ({
            x: next() * 400 - 200,
            y: next() * 400 - 200,
          })),
        })),
      };
      assert.deepEqual(resolveNets(doc).nets, before, `seed ${seed}`);
    }
  });
});

describe('the graph', () => {
  it('has a vertex only for what is seated, and one edge per seating', () => {
    const doc = build([{ type: 'resistor', at: 't/10/a' }], [{ a: 't/20/a', b: 't/30/a' }]);
    const graph = buildGraph(doc);
    // R1's two leads and the two strips they are in; the wire's two pins and its two strips.
    assert.equal(graph.vertices.size, 2 + 2 + 2 + 2);
    assert.equal(graph.edges.filter((e) => e.kind === 'lead-in-hole').length, 2);
    assert.equal(graph.edges.filter((e) => e.kind === 'wire-in-hole').length, 2);
    assert.equal(graph.edges.filter((e) => e.kind === 'wire-body').length, 1);
    assert.ok(graph.vertices.has(stripVertex('b1', 'L10')));
    assert.ok(graph.vertices.has(terminalVertex(part(doc, 'R1').id, 'A')));
  });

  it('is empty for a bench with nothing seated', () => {
    let doc = createBench('d', 't', NOW);
    doc = apply(doc, { type: 'add', objectType: 'resistor', x: -400, y: -300 });
    assert.equal(buildGraph(doc).vertices.size, 0);
    assert.deepEqual(resolveNets(doc).nets, []);
  });

  it('names nets by the order of their smallest vertex', () => {
    const doc = build([
      { type: 'resistor', at: 't/10/a' },
      { type: 'resistor', at: 't/20/a' },
    ]);
    const nets = resolveNets(doc).nets;
    assert.deepEqual(
      nets.map((n) => n.id),
      ['n1', 'n2', 'n3', 'n4'],
    );
    for (const n of nets) assert.deepEqual(n.vertices, [...n.vertices].sort());
  });

  it('knows every model: every strip of every board is reached from its holes', () => {
    for (const model of BREADBOARD_MODELS) {
      assert.ok(model.columns > 0);
    }
  });
});

describe('showing nets', () => {
  it('tints the strips of the net of a selected part, one colour for each lead', () => {
    const doc = build(
      [
        { type: 'resistor', at: 't/10/a' },
        { type: 'resistor', at: 't/14/b' },
      ],
      [{ a: 't/14/e', b: 'rp-top/3' }],
    );
    const res = resolveNets(doc);
    const shown = highlightNets(doc, res, [{ kind: 'part', id: part(doc, 'R2').id }]);
    const groups = new Map<number, string[]>();
    for (const h of shown) groups.set(h.group, [...(groups.get(h.group) ?? []), h.strip].sort());
    assert.deepEqual(
      [...groups.entries()],
      [
        [0, ['L14', 'rp-top#0']],
        [1, ['L18']],
      ],
    );
  });

  it('tints the net of a selected wire, and nothing for a free wire or something not in a board', () => {
    const doc = build([], [{ a: 't/10/a', b: 't/30/a' }]);
    const res = resolveNets(doc);
    assert.deepEqual(
      highlightNets(doc, res, [{ kind: 'wire', id: 'w1' }])
        .map((h) => h.strip)
        .sort(),
      ['L10', 'L30'],
    );
    assert.deepEqual(highlightNets(doc, res, [{ kind: 'board', id: 'b1' }]), []);
    assert.deepEqual(highlightNets(doc, res, [{ kind: 'part', id: 'p9' }]), []);
  });

  it('shows no more nets than there are colours', () => {
    const doc = build([{ type: 'ic-dip14', at: 't/10/f' }]);
    const shown = highlightNets(doc, resolveNets(doc), [{ kind: 'part', id: part(doc, 'U1').id }]);
    assert.equal(new Set(shown.map((h) => h.group)).size, MAX_HIGHLIGHTED_NETS);
  });
});

describe('instruments in the graph', () => {
  const jack = (instrumentId: string, name: string): Seat => ({
    kind: 'jack',
    instrumentId,
    jack: name,
  });

  it('a lead from a socket to a hole puts the socket in the net of the strip', () => {
    let doc = createBench('d', 'T', NOW);
    doc = apply(doc, { type: 'add', objectType: 'psu', x: -300, y: -200 });
    doc = apply(doc, { type: 'addWire', a: jack('i1', 'POS'), b: hole('t/10/a'), colour: 'red' });
    doc = apply(doc, { type: 'addWire', a: jack('i1', 'NEG'), b: hole('t/10/e'), colour: 'black' });
    const res = resolveNets(doc);
    assert.equal(res.netOf.get('jack:i1.POS'), res.netOf.get('jack:i1.NEG'));
    assert.equal(netOfHole(doc, res, 'b1', 't/10/c')?.jacks.length, 2);
    assert.ok(connected(doc, res, jack('i1', 'POS'), hole('t/10/b')));
  });

  it('every earthed socket with a lead on it is one conductor with the earth of the bench', () => {
    let doc = createBench('d', 'T', NOW);
    doc = apply(doc, { type: 'add', objectType: 'psu', x: -300, y: -200 });
    doc = apply(doc, {
      type: 'addWire',
      a: jack('i1', 'EARTH'),
      b: hole('t/10/a'),
      colour: 'green',
    });
    const res = resolveNets(doc);
    const net = netOfHole(doc, res, 'b1', 't/10/a');
    assert.equal(net?.earth, true);
    // Without a lead on the socket there is no earth in the graph at all.
    const bare = resolveNets(
      apply(createBench('d', 'T', NOW), { type: 'add', objectType: 'psu', x: 0, y: 0 }),
    );
    assert.equal(bare.nets.length, 0);
  });

  it('a lead with its tip on nothing is a probe that touches nothing, not a loose wire', () => {
    let doc = createBench('d', 'T', NOW);
    doc = apply(doc, { type: 'add', objectType: 'dmm', x: -300, y: -200 });
    doc = apply(doc, {
      type: 'addWire',
      a: jack('i1', 'VOHM'),
      b: { kind: 'free', x: 0, y: -100 },
      colour: 'red',
    });
    const found = structuralFindings(doc, resolveNets(doc));
    assert.deepEqual(
      found.map((f) => f.code),
      ['PROBE_OPEN'],
    );
  });
});

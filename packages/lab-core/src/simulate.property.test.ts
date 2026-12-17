import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { allHoles, findBreadboardModel } from './breadboard.ts';
import { objectDef } from './catalogue.ts';
import { resolveNets } from './connectivity.ts';
import { applyEdit, createBench } from './document.ts';
import type { BenchDocument, Edit, Seat } from './document.ts';
import { settleBench, simulate } from './simulate.ts';
import type { Settled } from './simulate.ts';

/**
 * Random benches against two checks that do not come from the solver's own report: Kirchhoff's current law at every
 * node and the balance of power, worked out again here from the node voltages and the element definitions. A resistor's
 * current is taken as (Va - Vb) / R, a current source's as its setting, and only the currents of elements that fix a
 * voltage (supplies, shorts, wires of an inductor) are taken from the solver, since nothing else says what they are.
 */

const NOW = '2026-12-15T00:00:00.000Z';

/** A small seeded generator (mulberry32), so a failing case can be named by its seed. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const VALUES = [1, 10, 47, 100, 330, 1e3, 4.7e3, 1e4, 1e5, 1e6];

export function randomBench(seed: number): BenchDocument {
  const next = random(seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
  let doc = createBench(`r${seed}`, 'Random', NOW, seed);
  const apply = (edit: Edit): boolean => {
    const r = applyEdit(doc, edit);
    if (r.error === undefined) doc = r.doc;
    return r.error === undefined;
  };
  apply({
    type: 'setBoardModel',
    id: 'b1',
    model: pick(['bb-830', 'bb-830-split', 'bb-400', 'bb-170']),
  });
  const model = findBreadboardModel(doc.boards[0]!.model)!;
  const holes = [...allHoles(model)];
  const hole = (): Seat => ({ kind: 'hole', boardId: 'b1', hole: pick(holes) });

  const count = 3 + Math.floor(next() * 8);
  for (let i = 0; i < count; i += 1) {
    const type = pick([
      'resistor',
      'resistor',
      'resistor',
      'potentiometer',
      'inductor',
      'switch',
      'capacitor',
    ]);
    if (!apply({ type: 'add', objectType: type, x: -500, y: -300 + i * 20 })) continue;
    const part = doc.parts.at(-1)!;
    const def = objectDef(type)!;
    if (type === 'resistor' || type === 'potentiometer')
      apply({
        type: 'setParam',
        target: { kind: 'part', id: part.id },
        key: 'resistance',
        value: pick(VALUES),
      });
    if (type === 'potentiometer')
      apply({
        type: 'setParam',
        target: { kind: 'part', id: part.id },
        key: 'position',
        value: pick([0, 25, 50, 100]),
      });
    if (type === 'switch')
      apply({
        type: 'setParam',
        target: { kind: 'part', id: part.id },
        key: 'closed',
        value: next() < 0.7,
      });
    const seat = hole();
    if (seat.kind === 'hole' && def.seatable)
      apply({ type: 'seatPart', partId: part.id, boardId: 'b1', hole: seat.hole });
  }

  const supplies = Math.floor(next() * 3);
  for (let i = 0; i < supplies; i += 1) {
    apply({ type: 'add', objectType: 'psu', x: -400 + i * 20, y: -250 });
    const id = doc.instruments.at(-1)!.id;
    const set = (key: string, value: number | boolean): void => {
      apply({ type: 'setParam', target: { kind: 'instrument', id }, key, value });
    };
    set('power', true);
    set('output', next() < 0.85);
    set('voltage', pick([1.5, 3.3, 5, 9, 12, 24]));
    set('currentLimit', pick([0.01, 0.1, 0.5, 1, 3]));
    set('protect', next() < 0.2);
  }
  const meters = Math.floor(next() * 3);
  for (let i = 0; i < meters; i += 1) {
    apply({ type: 'add', objectType: 'dmm', x: -100 + i * 20, y: -250 });
    const id = doc.instruments.at(-1)!.id;
    apply({
      type: 'setParam',
      target: { kind: 'instrument', id },
      key: 'mode',
      value: pick(['vdc', 'vdc', 'vac', 'madc', 'maac', 'adc', 'aac', 'ohm', 'cont', 'off']),
    });
  }

  const jacks: Seat[] = doc.instruments.flatMap((i) =>
    objectDef(i.type)!.terminals.map(
      (t) => ({ kind: 'jack', instrumentId: i.id, jack: t.name }) as Seat,
    ),
  );
  const ends = (): Seat => (jacks.length > 0 && next() < 0.45 ? pick(jacks) : hole());
  const wires = 4 + Math.floor(next() * 14);
  for (let i = 0; i < wires; i += 1)
    apply({ type: 'addWire', a: ends(), b: ends(), colour: 'red' });

  if (next() < 0.3)
    apply({ type: 'setSetting', key: 'contactResistance', value: pick([0.05, 0.5, 2]) });
  if (next() < 0.3) apply({ type: 'setSetting', key: 'toleranceMode', value: 'sampled' });
  if (next() < 0.2) apply({ type: 'setSetting', key: 'instrumentAccuracy', value: true });
  return doc;
}

interface Check {
  worstKcl: number;
  worstPower: number;
  islands: number;
}

/** KCL at every node of every solved island, and the balance of power, from the voltages and the definitions. */
function checkIslands(settled: Settled): Check {
  const out: Check = { worstKcl: 0, worstPower: 0, islands: 0 };
  for (const island of settled.solved.islands) {
    if (island.result.status !== 'ok') continue;
    out.islands += 1;
    const voltage = (node: string): number => island.voltage.get(node) ?? 0;
    const into = new Map<string, number>();
    const scale = new Map<string, number>();
    let power = 0;
    let powerScale = 0;
    const circuitElements = settled.compiled.elements
      .map((e) => e.element)
      .filter((e) => Object.values(e.nodes).every((n) => island.nodes.includes(n)));
    for (const e of circuitElements) {
      const a = e.nodes['A'] ?? e.nodes['P']!;
      const b = e.nodes['B'] ?? e.nodes['N']!;
      let current: number;
      if (e.type === 'resistor')
        current = (voltage(a) - voltage(b)) / (e.params['resistance'] as number);
      else if (e.type === 'dc_current') current = e.params['current'] as number;
      else current = island.elements.get(e.id)?.current ?? 0;
      // `current` is what flows into the first terminal and out of the second.
      into.set(a, (into.get(a) ?? 0) + current);
      into.set(b, (into.get(b) ?? 0) - current);
      scale.set(a, (scale.get(a) ?? 0) + Math.abs(current));
      scale.set(b, (scale.get(b) ?? 0) + Math.abs(current));
      const p = (voltage(a) - voltage(b)) * current;
      power += p;
      powerScale += Math.abs(p);
    }
    // An island whose every current is rounding (a supply across meters that are all at one potential) has no balance to
    // check: both sides are noise.
    const largest = Math.max(0, ...scale.values());
    if (largest < 1e-10) continue;
    for (const [node, sum] of into) {
      if (node === island.reference) continue;
      const s = scale.get(node) ?? 0;
      if (s > 1e-12) out.worstKcl = Math.max(out.worstKcl, Math.abs(sum) / s);
    }
    if (powerScale > 1e-12) out.worstPower = Math.max(out.worstPower, Math.abs(power) / powerScale);
  }
  return out;
}

const SEEDS = Number(process.env['PROPERTY_CASES'] ?? 300);

describe('random benches', () => {
  it(`settle, and satisfy Kirchhoff's current law and the balance of power (${SEEDS} benches)`, () => {
    let worstKcl = 0;
    let worstPower = 0;
    let solvedIslands = 0;
    let unverified = 0;
    for (let seed = 1; seed <= SEEDS; seed += 1) {
      const doc = randomBench(seed);
      const settled = settleBench(doc);
      assert.equal(
        settled.settled,
        true,
        `seed ${seed} did not settle in ${settled.passes} passes`,
      );
      const check = checkIslands(settled);
      solvedIslands += check.islands;
      // Only islands that the solver itself calls verified are held to the tight bound. Ill-conditioned ones, which mix
      // a 0.01 Ω supply with a megohm, are allowed a looser one, and counted.
      for (const island of settled.solved.islands) {
        if (island.result.status === 'ok' && !island.result.verification.verified) unverified += 1;
      }
      assert.ok(check.worstKcl < 1e-5, `seed ${seed}: KCL off by ${check.worstKcl}`);
      assert.ok(check.worstPower < 1e-5, `seed ${seed}: power off by ${check.worstPower}`);
      worstKcl = Math.max(worstKcl, check.worstKcl);
      worstPower = Math.max(worstPower, check.worstPower);
    }
    assert.ok(
      solvedIslands > SEEDS / 2,
      `only ${solvedIslands} islands were solved: the generator is too weak`,
    );
    console.log(
      `random benches: ${SEEDS}, islands solved ${solvedIslands}, not verified ${unverified}, worst KCL ${worstKcl.toExponential(2)}, worst power ${worstPower.toExponential(2)}`,
    );
  });

  it('gives the same answer twice, and the same answer when the parts, wires and instruments are listed in another order', () => {
    for (let seed = 1; seed <= Math.min(SEEDS, 150); seed += 1) {
      const doc = randomBench(seed);
      const first = simulate(doc);
      assert.deepEqual(simulate(doc), first, `seed ${seed}: not repeatable`);
      const shuffled: BenchDocument = {
        ...doc,
        parts: [...doc.parts].reverse(),
        wires: [...doc.wires].reverse(),
        instruments: [...doc.instruments].reverse(),
      };
      const again = simulate(shuffled, resolveNets(shuffled));
      assert.equal(again.passes, first.passes, `seed ${seed}: passes differ`);
      assert.deepEqual(Object.keys(again.displays).sort(), Object.keys(first.displays).sort());
      for (const [id, display] of Object.entries(first.displays)) {
        const other = again.displays[id]!;
        if (display.kind === 'psu') {
          const o = other as typeof display;
          assert.equal(o.mode, display.mode, `seed ${seed}: ${id} mode`);
          assert.equal(o.tripped, display.tripped);
          assert.ok(
            Math.abs(o.volts - display.volts) <= 1e-6 * (1 + Math.abs(display.volts)),
            `seed ${seed}: ${id} volts`,
          );
        } else if (display.kind === 'dmm') {
          const o = other as typeof display;
          assert.equal(o.state, display.state, `seed ${seed}: ${id} state`);
          assert.equal(o.text, display.text, `seed ${seed}: ${id} text`);
        }
      }
      assert.deepEqual(
        again.findings.map((f) => f.code).sort(),
        first.findings.map((f) => f.code).sort(),
        `seed ${seed}: findings differ`,
      );
    }
  });

  it('takes a time that a bench can bear: the median bench settles in a few milliseconds', () => {
    const times: number[] = [];
    for (let seed = 1; seed <= 60; seed += 1) {
      const doc = randomBench(seed);
      const start = performance.now();
      simulate(doc);
      times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    const median = times[Math.floor(times.length / 2)]!;
    const worst = times.at(-1)!;
    console.log(
      `settling a random bench: median ${median.toFixed(2)} ms, worst ${worst.toFixed(1)} ms`,
    );
    assert.ok(median < 50, `median ${median} ms`);
    assert.ok(worst < 1000, `worst ${worst} ms`);
  });
});

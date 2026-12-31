import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { BenchSolution, DmmDisplay } from './simulate.ts';
import { Bench, apply } from './testBench.ts';

/*
 * A 78xx on the board: the regulator at e1 with its three leads in columns 1, 2 and 3 of the lower half (IN, COM, OUT).
 * The supply goes to IN and the ground rail to COM; a meter reads the output against the rail.
 */

function bench(options: { model?: string; supply: number; load?: number }) {
  const b = new Bench();
  const psu = b.psu({ voltage: options.supply, currentLimit: 3 });
  const u = b.part('regulator', 'e1', { model: options.model ?? '7805' });
  b.lead(psu, 'POS', 'a1');
  b.lead(psu, 'NEG', 'T-1');
  b.jumper('a2', 'T-2');
  const dmm = b.dmm({ mode: 'vdc' });
  b.lead(dmm, 'VOHM', 'a3');
  b.lead(dmm, 'COM', 'T-3');
  if (options.load !== undefined) {
    b.part('resistor', 'f10', { resistance: options.load, tolerance: 0 });
    b.jumper('g10', 'b3');
    b.jumper('g14', 'T-4');
  }
  return { b, psu, dmm, u };
}

const out = (s: BenchSolution, id: string): number => (s.displays[id] as DmmDisplay).value!;
const codes = (s: BenchSolution): string[] => s.findings.map((f) => f.code);

describe('the 7805', () => {
  for (const [vin, expected] of [
    [12, 5],
    [9, 5],
    [7.5, 5],
  ] as const) {
    it(`gives 5 V from ${vin} V, with a 100 ohm load`, () => {
      const { b, dmm } = bench({ supply: vin, load: 100 });
      const s = b.run();
      assert.ok(Math.abs(out(s, dmm) - expected) < 0.01, `out ${out(s, dmm)}`);
      assert.equal(s.verified, true);
      assert.ok(!codes(s).includes('REGULATOR_DROPOUT'), codes(s).join());
    });
  }

  it('follows its input down at the dropout: 2 V below the input at 6 V and at 5 V, and says so', () => {
    for (const vin of [6, 5]) {
      const { b, dmm } = bench({ supply: vin, load: 100 });
      const s = b.run();
      assert.ok(Math.abs(out(s, dmm) - (vin - 2)) < 0.05, `${vin}: out ${out(s, dmm)}`);
      assert.ok(codes(s).includes('REGULATOR_DROPOUT'), codes(s).join());
    }
  });

  it('regulates against the load: 0.5 A instead of 50 mA lowers the output by the output resistance times the difference', () => {
    // 8 V in keeps the part inside what free air allows at 0.5 A (1.5 W); from 12 V it would shut itself down (3.5 W).
    const light = bench({ supply: 8, load: 100 });
    const heavy = bench({ supply: 8, load: 10 });
    // 2.5 W in a quarter-watt resistor would open it, which is another test.
    heavy.b.doc = apply(heavy.b.doc, { type: 'setSetting', key: 'damage', value: false });
    const a = out(light.b.run(), light.dmm);
    const d = out(heavy.b.run(), heavy.dmm);
    assert.ok(a - d > 0.005 && a - d < 0.02, `drop ${a - d} (${a}, ${d})`);
  });

  it('takes its quiescent current from the supply with no load', () => {
    const { b, psu } = bench({ supply: 10 });
    const amps = (b.run().displays[psu] as { amps: number }).amps;
    assert.ok(amps > 4e-3 && amps < 6e-3, `quiescent ${amps}`);
  });

  it('gives next to nothing with no supply: within 0.2 V of zero, which is what the two clamps of the model leave below the dropout', () => {
    const { b, dmm } = bench({ supply: 12, load: 100 });
    b.set('instrument', b.doc.instruments[0]!.id, 'output', false);
    const v = out(b.run(), dmm);
    assert.ok(Math.abs(v) < 0.2, `out ${v}`);
  });
});

describe('the 7812', () => {
  it('gives 12 V from 15 V and loses regulation at 12 V, 2 V below its input at 13 V', () => {
    const ok = bench({ model: '7812', supply: 15, load: 220 });
    assert.ok(Math.abs(out(ok.b.run(), ok.dmm) - 12) < 0.02, `out ${out(ok.b.run(), ok.dmm)}`);
    const low = bench({ model: '7812', supply: 13, load: 220 });
    const s = low.b.run();
    assert.ok(Math.abs(out(s, low.dmm) - 11) < 0.05, `out ${out(s, low.dmm)}`);
    assert.ok(codes(s).includes('REGULATOR_DROPOUT'));
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { simulate, withDamage } from './simulate.ts';
import type { PsuDisplay } from './simulate.ts';
import { Bench } from './testBench.ts';

function circuit(resistors: number[], volts = 10) {
  const b = new Bench();
  const psu = b.psu({ voltage: volts, currentLimit: 3 });
  const ids = resistors.map((ohms, k) =>
    b.part('resistor', `e${1 + 6 * k}`, { resistance: ohms, tolerance: 0 }),
  );
  b.lead(psu, 'POS', 'a1');
  b.lead(psu, 'NEG', 'a5');
  // The other resistors are put across the same two columns by jumpers.
  resistors.slice(1).forEach((_, k) => {
    b.jumper(`b${1 + 6 * (k + 1)}`, 'b1');
    b.jumper(`c${5 + 6 * (k + 1)}`, 'c5');
  });
  return { b, psu, ids };
}

describe('AT-D1: a resistor at twice its power rating', () => {
  it('fails open, is named, and the circuit is solved again with no current', () => {
    const { b, psu, ids } = circuit([190]);
    const s = b.run();
    assert.equal(s.partDamage.length, 1);
    assert.equal(s.partDamage[0]!.ref, 'R1');
    assert.equal(s.partDamage[0]!.quantity, 'power');
    assert.ok(s.partDamage[0]!.value > 0.5);
    assert.equal(
      s.findings.some((f) => f.code === 'PART_FAILED' && f.params['ref'] === 'R1'),
      true,
    );
    assert.equal((s.displays[psu] as PsuDisplay).amps, 0);
    // The failure is written into the bench, so it is saved, and the bench solved again is the same.
    const damaged = withDamage(b.doc, s.damage, s.trips, s.partDamage);
    assert.equal(damaged.parts.find((p) => p.id === ids[0])!.params['damaged'], true);
    const again = simulate(damaged);
    assert.equal(again.partDamage.length, 0);
    assert.equal(
      again.findings.some((f) => f.code === 'PART_FAILED'),
      true,
    );
    assert.equal((again.displays[psu] as PsuDisplay).amps, 0);
  });

  it('a part at its rating, and not twice it, is stressed and says so, but works', () => {
    const { b } = circuit([300], 9);
    const s = b.run();
    assert.equal(s.partDamage.length, 0);
    const finding = s.findings.find((f) => f.code === 'RATING_EXCEEDED');
    assert.ok(finding, 'a 0.27 W resistor in a 0.25 W part is stressed');
    assert.equal(finding.params['ref'], 'R1');
  });

  it('with the setting that lets things break turned off, nothing fails and the stress is still reported', () => {
    const { b } = circuit([190]);
    b.doc = { ...b.doc, settings: { ...b.doc.settings, damage: false } };
    const s = b.run();
    assert.equal(s.partDamage.length, 0);
    assert.equal(
      s.findings.some((f) => f.code === 'RATING_EXCEEDED'),
      true,
    );
  });
});

describe('AT-D2: two overstressed parts', () => {
  it('the more stressed fails first, and the order is the same on every run', () => {
    const { b } = circuit([100, 50]);
    const first = b.run();
    assert.deepEqual(
      first.partDamage.map((d) => d.ref),
      ['R2', 'R1'],
    );
    assert.deepEqual(
      b.run().partDamage.map((d) => d.ref),
      ['R2', 'R1'],
    );
  });

  it('equal stress is settled by name', () => {
    const { b } = circuit([100, 100]);
    assert.deepEqual(
      b.run().partDamage.map((d) => d.ref),
      ['R1', 'R2'],
    );
  });
});

describe('semiconductors under stress', () => {
  it('an LED across 5 V with 22 Ω takes 140 mA and fails open', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 5, currentLimit: 3 });
    b.part('resistor', 'e1', { resistance: 22, tolerance: 0 });
    const led = b.part('led', 'd5', { colour: 'red' });
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a6');
    const s = b.run();
    // The LED fails first, since the resistor is at 0.4 W (under twice its rating) when the LED is at 5 times its.
    assert.equal(s.partDamage[0]!.ref, 'D1');
    assert.equal(s.partDamage[0]!.quantity, 'current');
    assert.equal(s.leds[led], undefined);
  });
});

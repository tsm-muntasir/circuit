import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ScopeDisplay } from './scope.ts';
import type { DmmDisplay } from './simulate.ts';
import { Bench } from './testBench.ts';

/** A non-inverting amplifier on 9 V: the signal on pin 3, the feedback from pin 6 to pin 2, the other leg of the divider to pin 4. */
function amplifier(options: { signal: number; device?: string; rf?: number; rg?: number }) {
  const b = new Bench();
  const supply = b.psu({ voltage: 9 });
  const input = b.instrument('psu', -400, { power: true, output: true, voltage: options.signal });
  b.part('ic-dip8', 'f1', { device: options.device ?? 'LM741' });
  b.part('resistor', 'b3', { resistance: options.rf ?? 9000, tolerance: 0 });
  b.part('resistor', 'i2', { resistance: options.rg ?? 1000, tolerance: 0 });
  const dmm = b.dmm();
  b.lead(supply, 'POS', 'a2');
  b.lead(supply, 'NEG', 'g4');
  b.lead(input, 'POS', 'g3');
  b.lead(input, 'NEG', 'h4');
  b.jumper('c7', 'h2');
  b.jumper('j6', 'j4');
  b.lead(dmm, 'VOHM', 'c3');
  b.lead(dmm, 'COM', 'i4');
  return { b, dmm };
}

const reading = (s: ReturnType<Bench['run']>, id: string): number =>
  (s.displays[id] as DmmDisplay).value!;

describe('the op-amp in time', () => {
  // The input sits at 0.4 V, so that ten times it, 4 V, and the 0.7 V peak of the signal at 100 kHz are inside the rails of a 9 V supply.
  // At 1 V the output would be held at its limit, and what this test measured before the scope began from the steady state was the
  // output climbing to the limit from nothing at switch-on.
  it('the gain falls with frequency as the gain-bandwidth product says: 10 at low frequency, 7.07 at 100 kHz', () => {
    const b = new Bench();
    const supply = b.psu({ voltage: 9 });
    const generator = b.fgen({ shape: 'sine', frequency: 1e5, amplitude: 0.1, offset: 0.4 });
    const scope = b.scope({ timeDiv: 2e-6, ch2On: true });
    b.part('ic-dip8', 'f1', { device: 'LM741' });
    b.part('resistor', 'b3', { resistance: 9000, tolerance: 0 });
    b.part('resistor', 'i2', { resistance: 1000, tolerance: 0 });
    b.lead(supply, 'POS', 'a2');
    b.lead(supply, 'NEG', 'g4');
    b.lead(generator, 'OUT', 'g3');
    b.lead(generator, 'GND', 'h4');
    b.jumper('c7', 'h2');
    b.jumper('j6', 'j4');
    b.lead(scope, 'CH1', 'd3');
    b.lead(scope, 'CH1G', 'i4');
    b.lead(scope, 'CH2', 'h3');
    b.lead(scope, 'CH2G', 'h6');
    const display = b.run().displays[scope] as ScopeDisplay;
    assert.equal(display.state, 'ok', display.message);
    const out = display.channels[0].measurements!.vpp;
    const input = display.channels[1].measurements!.vpp;
    const gain = out / input;
    assert.ok(gain > 6.5 && gain < 7.7, `gain ${gain}`);
  });
});

describe('the op-amp macro-model', () => {
  it('a non-inverting amplifier has the gain 1 + Rf/Rg: 0.3 V in, 3.0 V out', () => {
    const { b, dmm } = amplifier({ signal: 0.3 });
    const s = b.run();
    assert.equal(s.verified, true, JSON.stringify(s.findings));
    // The LM741's offset of 1 mV is amplified by the gain of 11: 11 mV, and its bias current runs through the resistors.
    assert.ok(Math.abs(reading(s, dmm) - 3.011) < 0.005, `out ${reading(s, dmm)}`);
  });

  it('a unity-gain follower gives back its input', () => {
    const { b, dmm } = amplifier({ signal: 2.5, rf: 1, rg: 1e9 });
    assert.ok(Math.abs(reading(b.run(), dmm) - 2.5) < 0.01);
  });

  it('driven past the supply, the output stops a margin short of it', () => {
    const { b, dmm } = amplifier({ signal: 2 });
    const out = reading(b.run(), dmm);
    assert.ok(out > 7.0 && out < 7.8, `out ${out}`);
  });

  it('the LM358 does the same on its own pins: supply on 8 and 4, the first amplifier on 1, 2 and 3', () => {
    const b = new Bench();
    const supply = b.psu({ voltage: 9 });
    const input = b.instrument('psu', -400, { power: true, output: true, voltage: 0.3 });
    b.part('ic-dip8', 'f1', { device: 'LM358' });
    b.part('resistor', 'h1', { resistance: 9000, tolerance: 0 });
    b.part('resistor', 'j2', { resistance: 1000, tolerance: 0 });
    const dmm = b.dmm();
    b.lead(supply, 'POS', 'a1');
    b.lead(supply, 'NEG', 'g4');
    b.lead(input, 'POS', 'g3');
    b.lead(input, 'NEG', 'h4');
    b.jumper('i5', 'i2');
    b.jumper('i6', 'i4');
    b.lead(dmm, 'VOHM', 'i1');
    b.lead(dmm, 'COM', 'j4');
    const out = reading(b.run(), dmm);
    // The LM358's offset is 2 mV, times a gain of 10 (the 9 kΩ and the 1 kΩ), and its bias current is out of the pins.
    assert.ok(Math.abs(out - 3.02) < 0.006, `out ${out}`);
  });

  it('a generic IC is only a shape: it is named as left out, and nothing is solved for it', () => {
    const b = new Bench();
    b.part('ic-dip8', 'f1', { device: 'generic' });
    assert.deepEqual(
      b.run().findings.map((f) => f.code),
      ['PART_NOT_MODELLED'],
    );
  });
});

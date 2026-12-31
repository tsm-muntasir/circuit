import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AnalyzerDisplay } from '../meters/analyzer.ts';
import { Bench } from '../testBench.ts';

/**
 * The logic analyzer on a counter. The analog solve holds a logic output at the level the bench settled to, so a counter
 * could not be seen counting; on a net of the logic the analyzer reads the event-driven simulation, with the clock and the
 * delays of the part. The frequencies expected are the clock divided by two, four and eight: arithmetic, not a reading.
 */

const near = (actual: number | undefined, expected: number, relative: number, what = ''): void => {
  assert.ok(actual !== undefined, `${what}: no value`);
  assert.ok(
    Math.abs(actual - expected) <= relative * Math.abs(expected),
    `${what}: ${actual} is not ${expected} within ${relative}`,
  );
};

/** A 74161 at f1 counting a clock source of `frequency`, the analyzer on the clock and on QA, QB, QC. */
function counter(frequency: number, timeDiv: number) {
  const b = new Bench();
  const supply = b.psu({ voltage: 5 });
  b.lead(supply, 'POS', 'T+1');
  b.lead(supply, 'NEG', 'T-1');
  b.part('ic-dip16', 'f1', { device: '74161' });
  const h = (pin: number, k = 0): string =>
    pin <= 8 ? `${'ghij'[k]}${pin}` : `${'abcd'[k]}${17 - pin}`;
  b.jumper(h(16), 'T+2');
  b.jumper(h(8), 'T-2');
  for (const [i, pin] of [1, 7, 9, 10].entries()) b.jumper(h(pin), `T+${3 + i}`);
  const ck = b.loose('clock-source', { frequency, voltage: 5 });
  b.connect(`${ck}.OUT`, h(2));
  b.connect(`${ck}.GND`, 'T-3');
  const la = b.la({ timeDiv, mode: 'timing' });
  b.lead(la, 'CH0', h(2, 1));
  b.lead(la, 'CH1', h(14));
  b.lead(la, 'CH2', h(13));
  b.lead(la, 'CH3', h(12));
  b.lead(la, 'GND', 'T-4');
  return { b, la };
}

describe('the logic analyzer reads a counter in time', () => {
  it('a 1 MHz clock on a 74161: QA is 500 kHz, QB 250 kHz and QC 125 kHz', () => {
    const { b, la } = counter(1e6, 2e-6);
    const d = b.run().displays[la] as AnalyzerDisplay;
    assert.equal(d.state, 'ok');
    near(d.channels[0]!.frequency, 1e6, 1e-3, 'clock');
    near(d.channels[1]!.frequency, 5e5, 1e-3, 'QA');
    near(d.channels[2]!.frequency, 2.5e5, 1e-3, 'QB');
    // QC has a period of 8 us, and the window is 20 us: two rising edges at least.
    near(d.channels[3]!.frequency, 1.25e5, 1e-3, 'QC');
  });

  it('the outputs change after the clock edge by the delay of the part, not at the same sample', () => {
    const { b, la } = counter(1e6, 1e-7);
    const d = b.run().displays[la] as AnalyzerDisplay;
    const clock = d.channels[0]!.levels;
    const qa = d.channels[1]!.levels;
    // With 100 ns a division the samples are 1 ns apart. The first rise of QA follows a rise of the clock by 14 to 18 ns.
    const rise = (levels: string): number[] =>
      [...levels].flatMap((c, i) => (c === 'H' && levels[i - 1] === 'L' ? [i] : []));
    const clockRises = rise(clock);
    const qaRises = rise(qa);
    assert.ok(clockRises.length >= 1 && qaRises.length >= 1);
    const lag = qaRises[0]! - clockRises[0]!;
    assert.ok(lag >= 13 && lag <= 19, `lag ${lag} ns`);
  });

  it('with the analyzer in state mode the word is the count the bench settled to, as before', () => {
    const { b, la } = counter(1e6, 2e-6);
    b.set('instrument', la, 'mode', 'state');
    const d = b.run().displays[la] as AnalyzerDisplay;
    assert.equal(d.mode, 'state');
    assert.equal(d.channels[1]!.levels, '');
  });
});

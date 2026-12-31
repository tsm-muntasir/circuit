import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Bench } from '../testBench.ts';
import type { Panel } from '../testBench.ts';
import type { BenchSolution } from '../simulate.ts';
import type { AnalyzerDisplay } from './analyzer.ts';
import { appendState, holdAnalyzer, levelOf, transitions, wordValue } from './analyzer.ts';
import { levelPath } from './draw.ts';

const laOf = (s: BenchSolution, id: string): AnalyzerDisplay => {
  const d = s.displays[id];
  assert.equal(d?.kind, 'analyzer');
  return d as AnalyzerDisplay;
};
const codes = (s: BenchSolution): string[] => s.findings.map((f) => f.code);
const near = (actual: number | undefined, expected: number, relative: number, what = ''): void => {
  assert.ok(actual !== undefined, `${what}: no value`);
  assert.ok(
    Math.abs(actual - expected) <= relative * Math.abs(expected) + 1e-15,
    `${what}: ${actual} is not ${expected} within ${relative}`,
  );
};

/** A generator on column 1 making 0 to 5 V, the analyzer's CH0 on it and its ground clip on column 9. */
function clock(fgen: Panel = {}, la: Panel = {}) {
  const b = new Bench();
  const gen = b.fgen({ shape: 'square', frequency: 1000, amplitude: 2.5, offset: 2.5, ...fgen });
  const analyzer = b.la({ timeDiv: 1e-3, ...la });
  b.lead(gen, 'OUT', 'a1');
  b.lead(analyzer, 'CH0', 'b1');
  b.lead(analyzer, 'GND', 'a9');
  return { b, gen, analyzer };
}

describe('the logic analyzer in timing mode', () => {
  it('reads a 1 kHz square wave as 1 kHz, 1 ms and 50 percent', () => {
    const { b, analyzer } = clock({}, { trigChannel: '0' });
    const d = laOf(b.run(), analyzer);
    assert.equal(d.state, 'ok');
    const c = d.channels[0]!;
    assert.equal(c.levels.length, 1001);
    near(c.frequency, 1000, 1e-6);
    near(c.period, 1e-3, 1e-6);
    near(c.duty, 50, 1e-3);
    // The screen is ten periods of it, so there are ten rising edges and ten falling ones in it.
    assert.ok((c.rising ?? 0) >= 9 && (c.rising ?? 0) <= 11);
  });

  it('triggers on the rising edge, which is at the middle of the screen', () => {
    const { b, analyzer } = clock({}, { trigChannel: '0', trigSlope: 'rising' });
    const d = laOf(b.run(), analyzer);
    assert.equal(d.triggered, true);
    const levels = d.channels[0]!.levels;
    assert.equal(levels[499], 'L');
    assert.equal(levels[500], 'H');
    const falling = clock({}, { trigChannel: '0', trigSlope: 'falling' });
    const f = laOf(falling.b.run(), falling.analyzer);
    assert.equal(f.channels[0]!.levels[499], 'H');
    assert.equal(f.channels[0]!.levels[500], 'L');
  });

  it('reads the duty of the wave it is given: 25 percent', () => {
    const { b, analyzer } = clock({ duty: 25 }, { trigChannel: '0' });
    near(laOf(b.run(), analyzer).channels[0]!.duty, 25, 1e-2);
  });

  it('with the time base changed, the same wave has the frequency it had', () => {
    const { b, analyzer } = clock({ frequency: 5000 }, { timeDiv: 2e-4, trigChannel: '0' });
    const c = laOf(b.run(), analyzer).channels[0]!;
    near(c.frequency, 5000, 1e-6);
    near(c.period, 2e-4, 1e-6);
  });

  it('is free-running from switch-on without a trigger', () => {
    const { b, analyzer } = clock();
    const d = laOf(b.run(), analyzer);
    assert.equal(d.triggered, false);
    assert.equal(d.screen.t0, 0);
    assert.equal(d.channels[0]!.levels.length, 1001);
  });

  it('refuses a screen that would need more steps than the bench will solve', () => {
    const { b, analyzer } = clock({ frequency: 1e6 }, { timeDiv: 1 });
    const d = laOf(b.run(), analyzer);
    assert.equal(d.state, 'refused');
    assert.ok(d.refusal !== undefined && d.refusal.steps > d.refusal.max);
  });

  it('without its ground clip it reads nothing and says so', () => {
    const b = new Bench();
    const gen = b.fgen({ shape: 'square' });
    const la = b.la();
    b.lead(gen, 'OUT', 'a1');
    b.lead(la, 'CH0', 'b1');
    const s = b.run();
    const d = laOf(s, la);
    assert.equal(d.state, 'no-ground');
    assert.ok(codes(s).includes('LA_NO_GROUND'));
  });

  it('is idle with nothing connected', () => {
    const b = new Bench();
    const la = b.la();
    assert.equal(laOf(b.run(), la).state, 'idle');
  });
});

describe('the logic analyzer in state mode', () => {
  function levels(top = 5) {
    const b = new Bench();
    const psu = b.psu({ voltage: top });
    b.part('resistor', 'e1', { resistance: 1000, tolerance: 0 });
    b.part('resistor', 'd5', { resistance: 1000, tolerance: 0 });
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a9');
    const la = b.la({ mode: 'state' });
    b.lead(la, 'CH0', 'b1');
    b.lead(la, 'CH1', 'b9');
    b.lead(la, 'CH2', 'b5');
    b.lead(la, 'GND', 'c9');
    return { b, la };
  }

  it('reads the levels the circuit settled to: the top is high, the bottom low, the middle at 2.5 V high', () => {
    const { b, la } = levels(5);
    const d = laOf(b.run(), la);
    assert.equal(d.mode, 'state');
    assert.deepEqual(
      d.channels.slice(0, 3).map((c) => c.level),
      ['H', 'L', 'H'],
    );
    assert.equal(d.word, '-----HLH');
    // CH2 is 1, CH1 is 0, CH0 is 1: 0b101.
    assert.equal(d.value, 5);
  });

  it('a level between the thresholds is not a level: 3 V across two equal resistors is 1.5 V in the middle', () => {
    const { b, la } = levels(3);
    const d = laOf(b.run(), la);
    near(d.channels[2]!.volts!, 1.5, 1e-3);
    assert.equal(d.channels[2]!.level, 'X');
    assert.equal(d.value, undefined);
    // With the threshold moved to 1.4 V the same voltage is high.
    b.set('instrument', la, 'highThreshold', 1.4);
    assert.equal(laOf(b.run(), la).channels[2]!.level, 'H');
  });

  it('loads what it reads with its 1 megohm input', () => {
    const b = new Bench();
    const psu = b.psu({ voltage: 5 });
    b.part('resistor', 'e1', { resistance: 1e6, tolerance: 0 });
    b.part('resistor', 'd5', { resistance: 1e6, tolerance: 0 });
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a9');
    const la = b.la({ mode: 'state' });
    b.lead(la, 'CH0', 'b5');
    b.lead(la, 'GND', 'b9');
    // 1 M || 1 M = 500 k below 1 M above: 5 * 500k / 1.5M = 1.667 V, not 2.5.
    near(laOf(b.run(), la).channels[0]!.volts!, 5 / 3, 1e-4);
  });

  it('keeps the states that followed one another, without repeating one, to the last 64', () => {
    let history: string[] = [];
    history = appendState(history, '-----LLL');
    history = appendState(history, '-----LLL');
    history = appendState(history, '-----LLH');
    assert.deepEqual(history, ['-----LLL', '-----LLH']);
    const before = history;
    appendState(history, '-----LHL');
    assert.deepEqual(history, before);
    let long: string[] = [];
    for (let i = 0; i < 100; i += 1) long = appendState(long, `${i}`);
    assert.equal(long.length, 64);
    assert.equal(long[0], '36');
    assert.equal(long[63], '99');
  });
});

describe('the levels of a record', () => {
  it('has the threshold it crosses as the time of the edge, with hysteresis between the two', () => {
    // 0 V to 5 V and back over 5 s, and 0.8 V and 2 V thresholds.
    const time = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const values = [0, 1, 2, 3, 4, 5, 4, 3, 2, 1, 0];
    const { initial, events } = transitions(time, values, 0.8, 2);
    assert.equal(initial, 'L');
    assert.equal(events.length, 2);
    // Rises through 2 V at 2 s, falls through 0.8 V at 9.2 s: at 3 V and 2 V on the way down it is still high.
    assert.deepEqual(events[0], { time: 2, level: 'H' });
    near(events[1]!.time, 9.2, 1e-9);
    assert.equal(events[1]!.level, 'L');
  });

  it('classifies a voltage by the two thresholds', () => {
    assert.equal(levelOf(0.8, 0.8, 2), 'L');
    assert.equal(levelOf(0.81, 0.8, 2), 'X');
    assert.equal(levelOf(2, 0.8, 2), 'H');
  });

  it('turns a word into a number only when every connected input is at a level', () => {
    assert.equal(wordValue('-----HLH'), 5);
    assert.equal(wordValue('HHHHHHHH'), 255);
    assert.equal(wordValue('-----XLH'), undefined);
    assert.equal(wordValue('--------'), undefined);
  });

  it('holds the last display while stopped', () => {
    const { b, analyzer } = clock();
    const live = laOf(b.run(), analyzer);
    const stopped = holdAnalyzer({ run: false }, live, undefined);
    assert.equal(stopped.shown, live);
    const later = { ...live, word: 'changed' };
    assert.equal(holdAnalyzer({ run: false }, later, stopped.held).shown, live);
    assert.equal(holdAnalyzer({ run: true }, later, stopped.held).shown, later);
  });
});

describe('the path of a timing diagram', () => {
  it('has a vertical edge where the level changes and a dashed line where it is not known', () => {
    assert.deepEqual(levelPath('LLLHHH'), { path: 'M0 1H3V0H5', unknown: '' });
    assert.deepEqual(levelPath('HHXXLL'), { path: 'M0 0H2M4 1H5', unknown: 'M2 0.5H4' });
    assert.deepEqual(levelPath(''), { path: '', unknown: '' });
    assert.deepEqual(levelPath('H'), { path: 'M0 0H0', unknown: '' });
  });
});

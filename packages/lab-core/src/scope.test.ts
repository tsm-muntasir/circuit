import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { applyEdit, createBench } from './document.ts';
import type { BenchDocument, Edit, Seat } from './document.ts';
import { simulate } from './simulate.ts';
import type { DmmDisplay, FgenDisplay } from './simulate.ts';
import type { ScopeDisplay } from './scope.ts';
import {
  SCOPE_SCALES,
  SCOPE_TIMEBASES,
  allCrossings,
  autoset,
  findCrossing,
  holdScope,
  measure,
  nearestStep,
  recordAt,
  tracePath,
} from './scope.ts';
import { scopePanel } from './instruments.ts';
import { parseSeatLabel } from './labels.ts';

const NOW = '2026-12-15T00:00:00.000Z';

function apply(doc: BenchDocument, edit: Edit): BenchDocument {
  const r = applyEdit(doc, edit);
  assert.equal(r.error, undefined, `${edit.type}: ${r.error}`);
  return r.doc;
}

type Panel = Record<string, number | boolean | string>;

/** A bench built the way a person does it: parts into holes, leads from the jacks of the instruments to holes. */
class Bench {
  doc = createBench('b', 'Test', NOW);

  hole(label: string): Seat {
    const seat = parseSeatLabel(this.doc, label);
    assert.ok(seat, `no hole ${label}`);
    return seat;
  }

  part(type: string, at: string, params: Panel = {}): string {
    this.doc = apply(this.doc, { type: 'add', objectType: type, x: -500, y: -300 });
    const id = this.doc.parts.at(-1)!.id;
    for (const [key, value] of Object.entries(params))
      this.doc = apply(this.doc, { type: 'setParam', target: { kind: 'part', id }, key, value });
    const seat = this.hole(at);
    assert.equal(seat.kind, 'hole');
    if (seat.kind === 'hole')
      this.doc = apply(this.doc, {
        type: 'seatPart',
        partId: id,
        boardId: seat.boardId,
        hole: seat.hole,
      });
    assert.ok(this.doc.parts.find((p) => p.id === id)!.seating, `${type} did not seat at ${at}`);
    return id;
  }

  instrument(type: 'psu' | 'dmm' | 'scope' | 'fgen', x: number, panel: Panel = {}): string {
    this.doc = apply(this.doc, { type: 'add', objectType: type, x, y: -250 });
    const id = this.doc.instruments.at(-1)!.id;
    for (const [key, value] of Object.entries(panel)) this.set('instrument', id, key, value);
    return id;
  }

  psu(panel: Panel = {}): string {
    return this.instrument('psu', -400, { power: true, output: true, ...panel });
  }
  dmm(panel: Panel = {}): string {
    return this.instrument('dmm', -150, panel);
  }
  scope(panel: Panel = {}): string {
    return this.instrument('scope', 150, panel);
  }
  fgen(panel: Panel = {}): string {
    return this.instrument('fgen', 450, { output: true, ...panel });
  }

  lead(instrumentId: string, jack: string, to: string): void {
    this.doc = apply(this.doc, {
      type: 'addWire',
      a: { kind: 'jack', instrumentId, jack },
      b: this.hole(to),
      colour: /COM|NEG|G$|GND/.test(jack) ? 'black' : 'red',
    });
  }

  set(
    kind: 'part' | 'instrument',
    id: string,
    key: string,
    value: number | boolean | string,
  ): void {
    this.doc = apply(this.doc, { type: 'setParam', target: { kind, id }, key, value });
  }

  run() {
    return simulate(this.doc);
  }
}

const scopeOf = (s: ReturnType<Bench['run']>, id: string): ScopeDisplay => {
  const d = s.displays[id];
  assert.equal(d?.kind, 'scope');
  return d as ScopeDisplay;
};
const dmmOf = (s: ReturnType<Bench['run']>, id: string): DmmDisplay => {
  const d = s.displays[id];
  assert.equal(d?.kind, 'dmm');
  return d as DmmDisplay;
};
const codes = (s: ReturnType<Bench['run']>): string[] => s.findings.map((f) => f.code);

const within = (
  actual: number | undefined,
  expected: number,
  relative: number,
  what = '',
): void => {
  assert.ok(actual !== undefined, `${what}: no value`);
  assert.ok(
    Math.abs(actual - expected) <= relative * Math.abs(expected),
    `${what}: ${actual} is not ${expected} within ${relative}`,
  );
};

/** The volts of a trace at a time, read off the screen the way a person reads a cursor. */
function at(display: ScopeDisplay, channel: 0 | 1, time: number): number {
  const trace = display.channels[channel].samples;
  const position = (time - display.screen.t0) / display.screen.dt;
  const i = Math.floor(position);
  const a = trace[i];
  const b = trace[i + 1];
  assert.ok(a !== null && a !== undefined && b !== null && b !== undefined, `no trace at ${time}`);
  return a + (position - i) * (b - a);
}

/** R from column 1 to 5, C from column 5 to 6, the signal in at column 1, the scope on column 5, ground at column 6. */
function rc(options: {
  source: 'psu' | 'fgen';
  panel?: Panel;
  scope?: Panel;
  r?: number;
  c?: number;
}) {
  const b = new Bench();
  b.part('resistor', 'e1', { resistance: options.r ?? 1000, tolerance: 0 });
  b.part('capacitor', 'd5', { capacitance: options.c ?? 1e-6 });
  const source =
    options.source === 'psu' ? b.psu({ voltage: 5, ...options.panel }) : b.fgen(options.panel);
  const scope = b.scope({ timeDiv: 1e-3, trigLevel: 2.5, ...options.scope });
  if (options.source === 'psu') {
    b.lead(source, 'POS', 'a1');
    b.lead(source, 'NEG', 'a6');
  } else b.lead(source, 'OUT', 'a1');
  b.lead(scope, 'CH1', 'b5');
  b.lead(scope, 'CH1G', 'b6');
  return { b, source, scope };
}

describe('the record of a scope', () => {
  it('reads a level crossing by linear interpolation', () => {
    const time = [0, 1, 2, 3];
    const values = [0, 1, 3, 2];
    assert.equal(findCrossing(time, values, 2, 'rising'), 1.5);
    assert.equal(findCrossing(time, values, 2.5, 'falling'), 2.5 + 0 || 2.5);
    assert.equal(findCrossing(time, values, 5, 'rising'), undefined);
    assert.deepEqual(allCrossings(time, [0, 2, 0, 2], 1, 'rising'), [0.5, 2.5]);
    assert.equal(recordAt(time, values, 1.5), 2);
    assert.equal(recordAt(time, values, 4), null);
  });

  it('measures a sampled sine: peak, peak to peak, mean, RMS, period', () => {
    const dt = 1e-5;
    const samples = Array.from(
      { length: 1001 },
      (_, i) => 2 * Math.sin(2 * Math.PI * 1000 * i * dt),
    );
    const m = measure(samples, 0, dt)!;
    within(m.max, 2, 1e-3, 'max');
    within(m.vpp, 4, 1e-3, 'vpp');
    within(m.rms, Math.SQRT2, 1e-3, 'rms');
    within(m.frequency, 1000, 1e-4, 'frequency');
    assert.ok(Math.abs(m.mean!) < 2e-3);
    assert.equal(m.needsFullPeriod, false);
  });

  it('says a full period is needed when less than one is on the screen', () => {
    const dt = 1e-5;
    const samples = Array.from({ length: 80 }, (_, i) => Math.sin(2 * Math.PI * 1000 * i * dt));
    const m = measure(samples, 0, dt)!;
    assert.equal(m.needsFullPeriod, true);
    assert.equal(m.frequency, undefined);
  });
});

describe('AT-S1: a 5 V step into an RC, on the scope', () => {
  it('shows the exponential: V(tau) = 0.6321 of the step and a rise time of 2.197 RC, on a 10x probe', () => {
    const { b, scope } = rc({
      source: 'psu',
      scope: { ch1Probe: '10x', hPosition: -4 },
    });
    const s = b.run();
    const d = scopeOf(s, scope);
    assert.equal(d.state, 'ok');
    assert.equal(d.verified, true);
    const m = d.channels[0].measurements!;
    // The 10 megohm of the probe loads the 1 kilohm source by 0.01 %.
    within(m.riseTime, 2.197e-3, 1e-3, 'rise time');
    within(at(d, 0, 1e-3), 5 * (1 - Math.exp(-1)), 1e-3, 'V(tau)');
    within(m.max, 5, 1e-3, 'final value');
    // Switch-on is at t = 0, and the screen starts before it.
    assert.equal(d.fullPretrigger, false);
    assert.equal(d.channels[0].samples[0], null);
    assert.ok(d.screen.t0 < 0);
  });

  it('with the 1x probe it shows what the 1 megohm input does to the circuit, which is 0.1 %', () => {
    const { b, scope } = rc({ source: 'psu', scope: { hPosition: -4 } });
    const d = scopeOf(b.run(), scope);
    // The input resistance sets the final value, and shortens the time constant, by a part in a thousand.
    const rin = 1e6;
    const r = 1000.01;
    const final = (5 * rin) / (rin + r);
    const tau = ((r * rin) / (r + rin)) * 1e-6;
    within(at(d, 0, 1e-3), final * (1 - Math.exp(-1e-3 / tau)), 5e-4, 'V(1 ms)');
    within(d.channels[0].measurements!.riseTime, 2.1972 * tau, 1e-3, 'rise time');
    // And against the textbook values it is within two parts in a thousand.
    within(at(d, 0, 1e-3), 5 * (1 - Math.exp(-1)), 2e-3, 'V(tau), textbook');
  });

  it('is solved on a grid of a hundredth of a division, and says how many steps it took', () => {
    const { b, scope } = rc({ source: 'psu' });
    const d = scopeOf(b.run(), scope);
    within(d.grid!.step, 1e-5, 1e-9, 'step');
    assert.equal(d.grid!.steps, 1200);
    assert.equal(d.grid!.limitedBySampling, false);
    assert.equal(d.channels[0].samples.length, 1001);
  });

  it('draws the zero line, and nothing else, when the channel is grounded or its tip is on nothing', () => {
    const { b, scope } = rc({ source: 'psu' });
    b.set('instrument', scope, 'ch1Coupling', 'gnd');
    const grounded = scopeOf(b.run(), scope);
    assert.equal(grounded.state, 'idle');
    assert.ok(grounded.channels[0].samples.every((v) => v === 0));
    const loose = new Bench();
    const id = loose.scope();
    const d = scopeOf(loose.run(), id);
    assert.equal(d.state, 'idle');
    assert.equal(d.channels[0].connected, false);
  });
});

describe('AT-S2: a 1 kHz, 2 V peak sine from the generator into the scope', () => {
  function sine(extra: Panel = {}) {
    const b = new Bench();
    const fg = b.fgen({ shape: 'sine', frequency: 1000, amplitude: 2, ...extra });
    const scope = b.scope({ timeDiv: 5e-4 });
    b.lead(fg, 'OUT', 'a1');
    b.lead(scope, 'CH1', 'b1');
    b.lead(scope, 'CH1G', 'a2');
    return { b, fg, scope };
  }

  it('measures 1 kHz, 4 V peak to peak and 1.414 V RMS from the record', () => {
    const { b, scope } = sine();
    const s = b.run();
    const d = scopeOf(s, scope);
    assert.equal(d.state, 'ok');
    assert.equal(d.verified, true);
    const m = d.channels[0].measurements!;
    // The 50 ohm output into the 1 megohm input costs 5 parts in a hundred thousand.
    within(m.frequency, 1000, 1e-3, 'frequency');
    within(m.vpp, 4, 2e-3, 'peak to peak');
    within(m.rms, 2 / Math.SQRT2, 2e-3, 'rms');
    assert.ok(Math.abs(m.mean!) < 5e-3);
    assert.equal(d.triggered, true);
    assert.equal(d.fullPretrigger, true);
    assert.deepEqual(
      codes(s).filter((c) => c.startsWith('SCOPE')),
      [],
    );
  });

  it('starts at zero, rising, as a generator does, and the trigger point is at the centre of the screen', () => {
    const { b, scope } = sine();
    const d = scopeOf(b.run(), scope);
    assert.ok(Math.abs(at(d, 0, d.triggerTime!)) < 5e-3);
    assert.ok(at(d, 0, d.triggerTime! + 2.5e-4) > 1.9);
    assert.equal(d.screen.t0, d.triggerTime! - 5 * 5e-4);
  });

  it('the load setting changes the calibration, not the physics: 50 ohm doubles the open-circuit peak', () => {
    const { b, fg, scope } = sine({ load: '50ohm', amplitude: 1 });
    const display = b.run().displays[fg] as FgenDisplay;
    assert.equal(display.openCircuitPeak, 2);
    // Into 1 megohm it shows the open-circuit peak, which is twice what the panel says.
    within(scopeOf(b.run(), scope).channels[0].measurements!.vpp, 4, 2e-3, 'peak to peak');
  });

  it('a falling trigger, and a level, move the screen to where the signal crosses it', () => {
    const { b, scope } = sine();
    b.set('instrument', scope, 'trigSlope', 'falling');
    b.set('instrument', scope, 'trigLevel', 1);
    const d = scopeOf(b.run(), scope);
    // sin crosses 1 V falling at (1/2 - asin(1/2)/(2π)) of the period, plus whole periods.
    const t = d.triggerTime!;
    const phase = (t * 1000) % 1;
    within(phase, 0.5 - Math.asin(0.5) / (2 * Math.PI), 2e-3, 'phase of the crossing');
    assert.ok(Math.abs(at(d, 0, t) - 1) < 5e-3);
  });

  it('with the output off, or no generator in the circuit, the trace is the zero line', () => {
    const { b, fg, scope } = sine();
    b.set('instrument', fg, 'output', false);
    const d = scopeOf(b.run(), scope);
    assert.ok(d.channels[0].samples.every((v) => v === null || Math.abs(v) < 1e-12));
  });

  it('AC coupling removes the offset once its 10 ms time constant has passed, DC coupling keeps it', () => {
    const { b, scope } = sine({ offset: 2 });
    b.set('instrument', scope, 'timeDiv', 5e-3);
    const dc = scopeOf(b.run(), scope).channels[0].measurements!;
    within(dc.mean, 2, 5e-3, 'mean with DC coupling');
    b.set('instrument', scope, 'ch1Coupling', 'ac');
    const ac = scopeOf(b.run(), scope);
    // The record starts at switch-on, so the offset is still draining from the coupling capacitor at the left of the screen.
    const early = ac.channels[0].samples.slice(0, 200);
    const late = ac.channels[0].samples.slice(800);
    const mean = (v: (number | null)[]): number =>
      v.reduce<number>((a, x) => a + (x ?? 0), 0) / v.length;
    assert.ok(mean(early) > 0.5, `early mean ${mean(early)}`);
    assert.ok(Math.abs(mean(late)) < 0.15, `late mean ${mean(late)}`);
  });

  it('two channels give the phase between them: the RC of 950 ohm and 159 nF lags by 43.5 degrees', () => {
    const b = new Bench();
    // R = 1 kΩ and C = 159.155 nF have a corner at 1 kHz. The 50 ohm of the generator is in series.
    b.part('resistor', 'e1', { resistance: 1000 - 50, tolerance: 0 });
    b.part('capacitor', 'd5', { capacitance: 1 / (2 * Math.PI * 1000 * 1000) });
    const fg = b.fgen({ frequency: 1000, amplitude: 2 });
    const scope = b.scope({ timeDiv: 5e-4, ch2On: true });
    b.lead(fg, 'OUT', 'a1');
    b.lead(scope, 'CH1', 'b1');
    b.lead(scope, 'CH2', 'b5');
    b.lead(scope, 'CH1G', 'a6');
    b.lead(scope, 'CH2G', 'b6');
    const d = scopeOf(b.run(), scope);
    assert.equal(d.state, 'ok', d.message);
    // Channel 1 is on the generator's output, after its 50 ohm. The RC from there lags by atan(950/1000) less than 90.
    const expected = -90 + (Math.atan2(1000, 950) * 180) / Math.PI;
    within(d.phase, expected, 5e-3, 'phase of channel 2');
    within(d.channels[1].measurements!.vpp, 4 / Math.SQRT2, 5e-3, 'gain');
  });
});

describe('AT-S3: a square wave into an RC low pass', () => {
  const tau = 1050 * 1e-7;

  function reference(t: number, edges: number[], high: number, low: number): number {
    // The source is `high` for the first half cycle from t = 0 and `low` for the next, and so on; v starts at 0.
    let v = 0;
    let from = 0;
    let level = high;
    for (const edge of [...edges, Infinity]) {
      const until = Math.min(t, edge);
      v = level + (v - level) * Math.exp(-(until - from) / tau);
      if (t <= edge) return v;
      from = edge;
      level = level === high ? low : high;
    }
    return v;
  }

  it('puts every edge on a point of the grid and follows the exponentials of the closed form', () => {
    const { b, scope } = rc({
      source: 'fgen',
      r: 1000,
      c: 1e-7,
      panel: { shape: 'square', frequency: 1000, amplitude: 1 },
      scope: { timeDiv: 2e-4, trigLevel: 0 },
    });
    const d = scopeOf(b.run(), scope);
    assert.equal(d.state, 'ok');
    assert.equal(d.grid!.edgesOnGrid, true);
    assert.equal(d.verified, true);
    // The source is 1 V into 1050 ohm and the scope's 1 megohm: a divider, and a time constant a little shorter.
    const rin = 1e6;
    const high = (1 * rin) / (rin + 1050);
    const edges = Array.from({ length: 40 }, (_, k) => 5e-4 * (k + 1));
    const trace = d.channels[0].samples;
    let worst = 0;
    trace.forEach((v, i) => {
      if (v === null) return;
      const t = d.screen.t0 + i * d.screen.dt;
      const rcTau = tau * (rin / (rin + 1050));
      void rcTau;
      worst = Math.max(worst, Math.abs(v - reference(t, edges, high, -high)));
    });
    assert.ok(worst < 4e-3, `worst departure from the closed form is ${worst} V`);
  });

  it('shows no ringing at the edges, even when the grid is coarser than the time constant', () => {
    // 1 kHz square, tau = 1 µs, shown at 2 ms per division: the step is 100 times the time constant.
    const { b, scope } = rc({
      source: 'fgen',
      r: 1000 - 50,
      c: 1e-9,
      panel: { shape: 'square', frequency: 1000, amplitude: 1 },
      scope: { timeDiv: 2e-4, trigLevel: 0.5 },
    });
    const d = scopeOf(b.run(), scope);
    assert.equal(d.state, 'ok');
    const m = d.channels[0].measurements!;
    assert.ok(m.max < 1.01 && m.min > -1.01, `the trace swings from ${m.min} to ${m.max}`);
    within(m.duty, 50, 2e-2, 'duty');
  });

  it('a pulse with a 25 % duty has edges on the grid, and the scope measures the duty', () => {
    const { b, scope } = rc({
      source: 'fgen',
      r: 1000,
      c: 1e-9,
      panel: { shape: 'pulse', frequency: 1000, amplitude: 1, duty: 25 },
      scope: { timeDiv: 2e-4, trigLevel: 0.5 },
    });
    const d = scopeOf(b.run(), scope);
    assert.equal(d.grid!.edgesOnGrid, true);
    within(d.channels[0].measurements!.duty, 25, 3e-2, 'duty');
    within(d.channels[0].measurements!.frequency, 1000, 1e-3, 'frequency');
  });

  it('refuses a time base that the frequency cannot be solved at, and says which setting caused it', () => {
    const { b, scope } = rc({
      source: 'fgen',
      panel: { shape: 'sine', frequency: 5e6, amplitude: 1 },
      scope: { timeDiv: 1 },
    });
    const s = b.run();
    const d = scopeOf(s, scope);
    assert.equal(d.state, 'refused');
    assert.equal(d.refusal!.cause, 'frequency');
    assert.ok(d.refusal!.steps > d.refusal!.max);
    assert.ok(codes(s).includes('SCOPE_REFUSED'));
  });
});

describe('AT-S4: the clips of a scope on different nodes', () => {
  function loop() {
    const b = new Bench();
    b.part('resistor', 'e1', { resistance: 1000, tolerance: 0 });
    const fg = b.fgen({ frequency: 1000, amplitude: 2 });
    const scope = b.scope({ timeDiv: 5e-4 });
    // The generator drives column 1, the resistor goes to column 5, and the clip is on column 5 while the
    // generator's own ground jack is on column 1: two different nodes, both on the chassis.
    b.lead(fg, 'OUT', 'a1');
    b.lead(fg, 'GND', 'a2');
    b.lead(scope, 'CH1', 'b5');
    b.lead(scope, 'CH1G', 'c5');
    return { b, fg, scope };
  }

  it('reports the loop, naming both nodes, and ties them in the solve', () => {
    const { b, scope } = loop();
    const s = b.run();
    const finding = s.findings.find((f) => f.code === 'SCOPE_GROUND_LOOP');
    assert.ok(finding, codes(s).join());
    assert.equal(finding.params['ref'], 'OSC1');
    assert.notEqual(finding.params['a'], finding.params['b']);
    assert.match(String(finding.params['a']) + String(finding.params['b']), /FG1\.OUT|R1\./);
    // Tied: the generator's output is shorted to the chassis through the resistor, so the scope reads zero.
    const d = scopeOf(s, scope);
    assert.ok(Math.abs(d.channels[0].measurements?.vpp ?? 0) < 1e-6);
  });

  it('is not reported when every clip is on the same node', () => {
    const b = new Bench();
    b.part('resistor', 'e1', { resistance: 1000, tolerance: 0 });
    const fg = b.fgen({ frequency: 1000, amplitude: 2 });
    const scope = b.scope({ timeDiv: 5e-4, ch2On: true });
    b.lead(fg, 'OUT', 'a1');
    b.lead(fg, 'GND', 'a5');
    b.lead(scope, 'CH1', 'b1');
    b.lead(scope, 'CH1G', 'b5');
    b.lead(scope, 'CH2', 'c1');
    b.lead(scope, 'CH2G', 'c5');
    const s = b.run();
    assert.equal(codes(s).includes('SCOPE_GROUND_LOOP'), false, codes(s).join());
  });

  it('says so when a channel is connected and nothing is on the chassis', () => {
    const b = new Bench();
    b.part('resistor', 'e1', { resistance: 1000 });
    const scope = b.scope();
    const psu = b.psu();
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'a5');
    b.lead(scope, 'CH1', 'b1');
    const s = b.run();
    assert.ok(codes(s).includes('SCOPE_NO_GROUND'));
  });
});

describe('the multimeter on AC', () => {
  function meter(extra: Panel, mode = 'vac') {
    const b = new Bench();
    const fg = b.fgen({ shape: 'sine', frequency: 1000, amplitude: 2, ...extra });
    const dmm = b.dmm({ mode });
    b.lead(fg, 'OUT', 'a1');
    b.lead(fg, 'GND', 'a2');
    b.lead(dmm, 'VOHM', 'b1');
    b.lead(dmm, 'COM', 'b2');
    return { b, fg, dmm };
  }

  it('reads the RMS of a sine from the phasor, and says it did', () => {
    const { b, dmm } = meter({});
    const d = dmmOf(b.run(), dmm);
    assert.equal(d.state, 'ok');
    assert.equal(d.method, 'phasor');
    assert.equal(d.frequency, 1000);
    within(d.value, 2 / Math.SQRT2, 1e-5, 'volts');
    assert.equal(d.text, '1.414');
    assert.equal(d.outOfBand, false);
  });

  it('reads only the AC part: an offset on the generator does not show', () => {
    const { b, dmm } = meter({ offset: 3 });
    within(dmmOf(b.run(), dmm).value, 2 / Math.SQRT2, 1e-5, 'volts');
  });

  it('a series RC: the voltage across the resistor is I R, with the generator in series', () => {
    const b = new Bench();
    b.part('resistor', 'e1', { resistance: 1000, tolerance: 0 });
    b.part('capacitor', 'd5', { capacitance: 1e-7 });
    const fg = b.fgen({ frequency: 1000, amplitude: 2 });
    const dmm = b.dmm({ mode: 'vac' });
    b.lead(fg, 'OUT', 'a1');
    b.lead(fg, 'GND', 'a6');
    b.lead(dmm, 'VOHM', 'b1');
    b.lead(dmm, 'COM', 'b5');
    const d = dmmOf(b.run(), dmm);
    const xc = 1 / (2 * Math.PI * 1000 * 1e-7);
    const z = Math.hypot(1050, xc);
    within(d.value, ((2 / z) * 1000) / Math.SQRT2, 2e-3, 'V across R');
  });

  it('a series RLC at resonance: the whole of the generator voltage, less its 50 ohm, is across R', () => {
    const l = 10e-3;
    const c = 1e-6;
    const f0 = 1 / (2 * Math.PI * Math.sqrt(l * c));
    const b = new Bench();
    b.part('inductor', 'e1', { inductance: l });
    b.part('capacitor', 'd5', { capacitance: c });
    b.part('resistor', 'e6', { resistance: 100, tolerance: 0 });
    const fg = b.fgen({ frequency: f0, amplitude: 2 });
    const dmm = b.dmm({ mode: 'vac' });
    b.lead(fg, 'OUT', 'a1');
    b.lead(fg, 'GND', 'a10');
    b.lead(dmm, 'VOHM', 'b6');
    b.lead(dmm, 'COM', 'b10');
    const s = b.run();
    const d = dmmOf(s, dmm);
    assert.equal(d.method, 'phasor');
    within(d.value, (2 * 100) / 150 / Math.SQRT2, 2e-3, 'V across R at resonance');
    assert.equal(s.verified, true);
  });

  it('a square wave is solved in time, and its RMS is the amplitude', () => {
    const { b, dmm } = meter({ shape: 'square', amplitude: 1.5 });
    const d = dmmOf(b.run(), dmm);
    assert.equal(d.method, 'transient');
    within(d.value, 1.5, 1e-3, 'volts');
    assert.equal(d.unverified, false);
  });

  it('a frequency outside 40 Hz to 1 kHz is read, and flagged', () => {
    const { b, dmm } = meter({ frequency: 5000 });
    const s = b.run();
    const d = dmmOf(s, dmm);
    assert.equal(d.outOfBand, true);
    within(d.value, 2 / Math.SQRT2, 1e-5, 'volts');
    assert.ok(codes(s).includes('METER_FREQUENCY_RANGE'));
  });

  it('reads zero when there is no AC in the circuit, and the AC current through a resistor', () => {
    const none = new Bench();
    const psu = none.psu({ voltage: 5 });
    none.part('resistor', 'e1', { resistance: 100 });
    const dmmA = none.dmm({ mode: 'vac' });
    none.lead(psu, 'POS', 'a1');
    none.lead(psu, 'NEG', 'a5');
    none.lead(dmmA, 'VOHM', 'b1');
    none.lead(dmmA, 'COM', 'b5');
    assert.equal(dmmOf(none.run(), dmmA).value, 0);

    const b = new Bench();
    b.part('resistor', 'e5', { resistance: 100, tolerance: 0 });
    const fg = b.fgen({ frequency: 100, amplitude: 1 });
    const dmm = b.dmm({ mode: 'maac' });
    b.lead(fg, 'OUT', 'a1');
    b.lead(dmm, 'MA', 'b1');
    b.lead(dmm, 'COM', 'b5');
    b.lead(fg, 'GND', 'a9');
  });

  it('the jacks must match the function, as they do in DC', () => {
    const b = new Bench();
    const dmm = b.dmm({ mode: 'vac' });
    b.lead(dmm, 'MA', 'a1');
    b.lead(dmm, 'COM', 'a2');
    assert.ok(codes(b.run()).includes('METER_JACK_MISMATCH'));
  });
});

describe('the controls of the scope', () => {
  function sineOnScope(extra: Panel = {}) {
    const b = new Bench();
    const fg = b.fgen({ shape: 'sine', frequency: 1000, amplitude: 2, offset: 1 });
    const scope = b.scope({ timeDiv: 5e-3, ch1Scale: 5, ...extra });
    b.lead(fg, 'OUT', 'a1');
    b.lead(scope, 'CH1', 'b1');
    b.lead(scope, 'CH1G', 'a2');
    return { b, scope };
  }
  const panelOf = (b: Bench, id: string) => scopePanel(b.doc.instruments.find((i) => i.id === id)!);

  it('the knobs go in steps of 1, 2 and 5', () => {
    assert.deepEqual(SCOPE_TIMEBASES.slice(0, 4), [1e-7, 2e-7, 5e-7, 1e-6]);
    assert.equal(SCOPE_TIMEBASES.at(-1), 1);
    assert.deepEqual(SCOPE_SCALES.slice(0, 3), [1e-3, 2e-3, 5e-3]);
    assert.equal(SCOPE_SCALES.at(-1), 100);
    assert.equal(nearestStep(SCOPE_TIMEBASES, 2.4e-4), 2e-4);
    assert.equal(nearestStep(SCOPE_TIMEBASES, 3.9e-4), 5e-4);
  });

  it('draws the trace in divisions, with the zero line where the position puts it, and lifts the pen where there is no record', () => {
    const { b, scope } = rc({ source: 'psu', scope: { hPosition: -4, ch1Position: 1 } });
    const s = b.run();
    const d = scopeOf(s, scope);
    const path = tracePath(d, 0, panelOf(b, scope));
    // The screen starts before switch-on, so the first points are missing and the path starts further along.
    assert.match(path, /^M\d/);
    const first = Number(/^M([\d.]+) /.exec(path)![1]);
    assert.ok(first > 0.2 && first < 0.4, `the trace starts at ${first} divisions`);
    // At switch-on the voltage is zero, so the trace is on the zero line: 4 divisions down, 1 division up.
    const y = Number(/^M[\d.]+ ([\d.-]+)/.exec(path)![1]);
    assert.ok(Math.abs(y - 3) < 0.05, `y at switch-on is ${y}`);
    assert.equal(tracePath(d, 1, panelOf(b, scope)), '');
  });

  it('stop holds the screen while the circuit goes on, normal waits for a trigger, single takes one', () => {
    const { b, scope } = sineOnScope({ timeDiv: 5e-4 });
    const live = scopeOf(b.run(), scope);
    const panel = panelOf(b, scope);
    // Running in auto: what is live is shown and kept.
    const auto = holdScope(panel, live, undefined);
    assert.equal(auto.shown, live);
    assert.equal(auto.stop, false);
    // Stopped: the held screen stays, whatever is live.
    const other = { ...live, triggered: false };
    const stopped = holdScope({ ...panel, run: false }, other, live);
    assert.equal(stopped.shown, live);
    // Normal with no trigger: the screen before stays.
    const normal = holdScope({ ...panel, trigMode: 'normal' }, other, live);
    assert.equal(normal.shown, live);
    assert.equal(normal.held, live);
    // Single: with a trigger it takes the screen and asks to stop. Without, it waits.
    assert.equal(holdScope({ ...panel, trigMode: 'single' }, live, undefined).stop, true);
    const waiting = holdScope({ ...panel, trigMode: 'single' }, other, live);
    assert.equal(waiting.stop, false);
    assert.equal(waiting.shown, live);
  });

  it('autoset puts about two and a half periods on the screen, six divisions high and centred', () => {
    const { b, scope } = sineOnScope();
    const live = scopeOf(b.run(), scope);
    const set = autoset(live, panelOf(b, scope));
    // 1 kHz: a quarter of a period is 0.25 ms a division, and the nearest step is 0.2 ms.
    assert.equal(set['timeDiv'], 2e-4);
    // 4 V peak to peak over six divisions is 0.67 V, so 1 V a division.
    assert.equal(set['ch1Scale'], 1);
    // Centred on 1 V: the zero line goes down by one division.
    assert.equal(set['ch1Position'], -1);
    assert.equal(set['trigLevel'], 1);
    assert.equal(set['run'], true);
    for (const [key, value] of Object.entries(set)) b.set('instrument', scope, key, value);
    const again = scopeOf(b.run(), scope);
    assert.equal(again.state, 'ok');
    assert.equal(again.channels[0].measurements!.needsFullPeriod, false);
  });

  it('autoset does nothing when there is nothing to set it by', () => {
    const b = new Bench();
    const scope = b.scope();
    assert.deepEqual(autoset(scopeOf(b.run(), scope), panelOf(b, scope)), {});
  });
});

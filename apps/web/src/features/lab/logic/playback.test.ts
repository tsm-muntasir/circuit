import {
  compile,
  createRcStepDocument,
  createSeriesRlcDocument,
  createVoltageDividerDocument,
  solveTransient,
} from '@eee/circuit-engine';
import type { SchematicDocument, TransientSolved } from '@eee/circuit-engine';
import { describe, expect, it } from 'vitest';
import {
  FLOW_PIXELS_PER_RUN,
  PLAYBACK_SECONDS,
  flowModelFor,
  frameAt,
  indexAt,
  lanesAt,
  locate,
  signalsOf,
} from './playback';

function rcRun(): {
  doc: SchematicDocument;
  result: TransientSolved;
  nodes: Record<string, string>;
} {
  const { doc } = createRcStepDocument();
  const compiled = compile(doc);
  const result = solveTransient(compiled.circuit!, {
    stopTime: 5e-3,
    timeStep: 2e-5,
    initial: 'zero',
  });
  if (result.status !== 'ok') throw new Error('the RC step should solve');
  return { doc, result, nodes: compiled.terminalNodes };
}

describe('finding the moment in a run', () => {
  const time = [0, 1, 2, 4];

  it('picks the last sample at or before t, clamped to the run', () => {
    expect(indexAt(time, -1)).toBe(0);
    expect(indexAt(time, 0)).toBe(0);
    expect(indexAt(time, 1.5)).toBe(1);
    expect(indexAt(time, 2)).toBe(2);
    expect(indexAt(time, 3.9)).toBe(2);
    expect(indexAt(time, 4)).toBe(3);
    expect(indexAt(time, 99)).toBe(3);
    expect(indexAt([], 1)).toBe(0);
  });

  it('says how far t is between two samples', () => {
    expect(locate(time, 3)).toEqual({ index: 2, next: 3, fraction: 0.5 });
    expect(locate(time, 4)).toEqual({ index: 3, next: 3, fraction: 0 });
    expect(locate(time, 0)).toEqual({ index: 0, next: 1, fraction: 0 });
  });

  it('plays a whole run in eight seconds at speed 1', () => {
    expect(PLAYBACK_SECONDS).toBe(8);
  });
});

describe('the frame of an RC step at time t', () => {
  const { result } = rcRun();
  // 5 V step through 1 kohm into 1 uF: tau = 1 ms, v_C(t) = 5 (1 - e^(-t/tau)).
  const vc = (t: number) => 5 * (1 - Math.exp(-t / 1e-3));

  it('has the capacitor at its closed-form voltage, between samples too', () => {
    for (const t of [0, 1e-3, 2.5e-3, 5e-3, 3.33e-4]) {
      const frame = frameAt(result, t);
      expect(Math.abs(frame.elements['C1']!.voltage - vc(t))).toBeLessThan(5e-3);
    }
  });

  it('balances power at every moment: what the sources deliver is what the rest absorb', () => {
    for (const t of [1e-5, 4e-4, 1e-3, 3e-3, 5e-3]) {
      const f = frameAt(result, t);
      expect(Math.abs(f.delivered - f.absorbed)).toBeLessThanOrEqual(
        1e-6 * Math.max(f.delivered, 1e-9) + 1e-12,
      );
    }
  });

  it('stores the energy half C V squared in the capacitor', () => {
    const f = frameAt(result, 5e-3);
    expect(f.storedEnergy).toBeCloseTo(0.5 * 1e-6 * f.elements['C1']!.voltage ** 2, 9);
  });

  it('clamps the time into the run', () => {
    expect(frameAt(result, 99).time).toBe(result.time[result.time.length - 1]);
    expect(frameAt(result, -1).time).toBe(0);
  });
});

describe('flow along the wires of the RC step', () => {
  const { doc, result, nodes } = rcRun();
  const model = flowModelFor(doc, nodes, result);

  it('has a lane for every wire, with the same current in the whole series loop', () => {
    expect(model.undetermined).toEqual([]);
    expect(model.lanes).toHaveLength(Object.keys(doc.wires).length);
    const at = lanesAt(model, result.time, 2e-4);
    const expected = (5 / 1000) * Math.exp(-2e-4 / 1e-3);
    for (const lane of at) {
      expect(Math.abs(Math.abs(lane.current) - expected)).toBeLessThan(1e-5);
    }
    // All lanes in the one loop have the same magnitude.
    const magnitudes = at.map((l) => Math.abs(l.current));
    expect(Math.max(...magnitudes) - Math.min(...magnitudes)).toBeLessThan(1e-9);
  });

  it('moves the marks with the charge: monotone for a one-way current, and by the full scale over the run', () => {
    for (const lane of model.lanes) {
      const sign = Math.sign(lane.travel[lane.travel.length - 1]!);
      for (let k = 1; k < lane.travel.length; k += 1) {
        expect((lane.travel[k]! - lane.travel[k - 1]!) * sign).toBeGreaterThanOrEqual(-1e-9);
      }
      expect(Math.abs(lane.travel[lane.travel.length - 1]!)).toBeCloseTo(FLOW_PIXELS_PER_RUN, 6);
    }
  });

  it('slows as the capacitor charges, because the current dies away', () => {
    const lane = model.lanes[0]!;
    const early = Math.abs(lanesAt(model, result.time, 1e-4)[0]!.current);
    const late = Math.abs(lanesAt(model, result.time, 4.5e-3)[0]!.current);
    expect(late).toBeLessThan(0.02 * early);
    expect(lane.travel.length).toBe(result.time.length);
  });

  it('reports strength relative to the largest current in the run', () => {
    const first = lanesAt(model, result.time, 0);
    expect(Math.max(...first.map((l) => l.strength))).toBeGreaterThan(0.99);
    const last = lanesAt(model, result.time, 5e-3);
    expect(Math.max(...last.map((l) => l.strength))).toBeLessThan(0.02);
  });
});

describe('a steady current moves the marks at a steady rate', () => {
  it('is half way along at half time', () => {
    const { doc } = createVoltageDividerDocument();
    const compiled = compile(doc);
    const result = solveTransient(compiled.circuit!, {
      stopTime: 1e-3,
      timeStep: 1e-5,
      initial: 'zero',
    });
    if (result.status !== 'ok') throw new Error('should solve');
    const model = flowModelFor(doc, compiled.terminalNodes, result);
    const lane = model.lanes[0]!;
    const half = lane.travel[Math.floor(lane.travel.length / 2)]!;
    expect(half / lane.travel[lane.travel.length - 1]!).toBeCloseTo(0.5, 1);
  });
});

describe('an AC current swings the marks back and forth', () => {
  it('reverses direction each half cycle, so the net travel stays small', () => {
    const { doc } = createSeriesRlcDocument();
    const compiled = compile(doc);
    // 159.2 Hz: three periods of 6.28 ms.
    const result = solveTransient(compiled.circuit!, {
      stopTime: 0.0189,
      timeStep: 2e-5,
      initial: 'zero',
    });
    if (result.status !== 'ok') throw new Error('should solve');
    const lane = flowModelFor(doc, compiled.terminalNodes, result).lanes[0]!;
    let reversals = 0;
    for (let k = 2; k < lane.travel.length; k += 1) {
      const a = lane.travel[k - 1]! - lane.travel[k - 2]!;
      const b = lane.travel[k]! - lane.travel[k - 1]!;
      if (a > 0 && b < 0) reversals += 1;
    }
    expect(reversals).toBeGreaterThanOrEqual(2);
    // The busiest wire sets the scale from the total back-and-forth, so no end point reaches the full scale.
    expect(Math.max(...lane.travel.map(Math.abs))).toBeLessThan(FLOW_PIXELS_PER_RUN / 2);
  });
});

describe('signals of a run', () => {
  it('lists node voltages and each part’s voltage, current and power, with power as the product', () => {
    const { result } = rcRun();
    const signals = signalsOf(result);
    const byId = new Map(signals.map((s) => [s.id, s]));
    expect(byId.get('i:R1')!.unit).toBe('A');
    expect(byId.get('v:C1')!.unit).toBe('V');
    expect(byId.get('p:R1')!.unit).toBe('W');
    const k = 40;
    expect(byId.get('p:R1')!.values[k]).toBeCloseTo(
      byId.get('v:R1')!.values[k]! * byId.get('i:R1')!.values[k]!,
      15,
    );
    expect([...byId.keys()].some((id) => id.startsWith('n:'))).toBe(true);
  });
});

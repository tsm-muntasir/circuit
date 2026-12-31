import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Bench } from './testBench.ts';
import type { Panel } from './testBench.ts';
import type { FgenDisplay } from './simulate.ts';
import type { ScopeDisplay, ScopeGhost } from './scope.ts';
import { PERSISTENCE_DEPTH, keepScreens, samplesPath, withGhosts } from './scope.ts';
import { fgenOpenCircuit, fgenPanel } from './instruments.ts';

/**
 * The additions to the scope and the generator in Phase 5, each against a value worked out by hand from the circuit, not from
 * the bench: the divider an output impedance makes with a load, the peak of an offset sine, the screens that persistence keeps.
 */

const scopeOf = (s: ReturnType<Bench['run']>, id: string): ScopeDisplay => {
  const d = s.displays[id];
  assert.equal(d?.kind, 'scope');
  return d as ScopeDisplay;
};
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

function sine(fgen: Panel = {}, scope: Panel = {}) {
  const b = new Bench();
  const fg = b.fgen({ shape: 'sine', frequency: 1000, amplitude: 1, ...fgen });
  const osc = b.scope({ timeDiv: 5e-4, ...scope });
  b.lead(fg, 'OUT', 'a1');
  b.lead(osc, 'CH1', 'b1');
  b.lead(osc, 'CH1G', 'a2');
  return { b, fg, osc };
}

describe('the output impedance of the generator', () => {
  it('is 50 ohm unless the panel says another, and the panel can say 75 or 600', () => {
    const b = new Bench();
    const fg = b.fgen();
    assert.equal(fgenPanel(b.doc.instruments.find((i) => i.id === fg)!).outputImpedance, 50);
    b.set('instrument', fg, 'outputImpedance', '600');
    assert.equal(fgenPanel(b.doc.instruments.find((i) => i.id === fg)!).outputImpedance, 600);
  });

  it('makes a divider with the load: 600 ohm into 1 kohm across a 1 megohm scope gives 1.2495 V peak to peak', () => {
    const { b, osc } = sine({ outputImpedance: '600', amplitude: 1 });
    b.part('resistor', 'e1', { resistance: 1000, tolerance: 0 });
    // The resistor from column 1 to column 5 is the load, to the chassis through the scope's ground clip on column 5.
    b.lead(osc, 'CH1G', 'a5');
    const d = scopeOf(b.run(), osc);
    // The load is 1 kohm in parallel with 1 Mohm = 999.001 ohm. Vpp = 2 * 1 * 999.001 / (999.001 + 600) = 1.24952.
    const load = (1000 * 1e6) / (1000 + 1e6);
    within(d.channels[0].measurements!.vpp, (2 * load) / (load + 600), 2e-3, 'Vpp');
  });

  it('at 50 ohm the same divider gives 1.9047 V peak to peak, and 75 ohm gives 1.8603', () => {
    for (const [ohms, expected] of [
      ['50', 2 * (999.001 / (999.001 + 50))],
      ['75', 2 * (999.001 / (999.001 + 75))],
    ] as const) {
      const { b, osc } = sine({ outputImpedance: ohms });
      b.part('resistor', 'e1', { resistance: 1000, tolerance: 0 });
      b.lead(osc, 'CH1G', 'a5');
      within(scopeOf(b.run(), osc).channels[0].measurements!.vpp, expected, 2e-3, `Vpp at ${ohms}`);
    }
  });

  it('with the load set to 50 ohm the open circuit is the amplitude times (Rout + 50) / 50', () => {
    const { b, fg } = sine({ load: '50ohm', amplitude: 1, outputImpedance: '75' });
    const display = b.run().displays[fg] as FgenDisplay;
    // (75 + 50) / 50 = 2.5.
    assert.equal(display.openCircuitPeak, 2.5);
    assert.equal(display.outputImpedance, 75);
    assert.equal(display.limited, false);
  });

  it('is limited to 20 V of open circuit, and the display says it was', () => {
    const { b, fg } = sine({ load: '50ohm', amplitude: 3, outputImpedance: '600' });
    const display = b.run().displays[fg] as FgenDisplay;
    // 3 V into 50 ohm through 600 ohm would need 39 V.
    assert.equal(display.openCircuitPeak, 20);
    assert.equal(display.limited, true);
    assert.deepEqual(
      fgenOpenCircuit({ ...fgenPanel(b.doc.instruments.find((i) => i.id === fg)!) }),
      { peak: 20, limited: true },
    );
  });
});

describe('the peak measurement of the scope', () => {
  it('is the largest excursion from zero: an offset sine of 1 V peak and 0.5 V offset peaks at 1.5 V', () => {
    const { b, osc } = sine({ amplitude: 1, offset: 0.5 });
    const m = scopeOf(b.run(), osc).channels[0].measurements!;
    within(m.max, 1.5, 3e-3, 'max');
    within(m.min, -0.5, 3e-3, 'min');
    within(m.peak, 1.5, 3e-3, 'peak');
    within(m.vpp, 2, 3e-3, 'Vpp');
  });

  it('is the negative excursion when that is the larger: offset -0.5 V', () => {
    const { b, osc } = sine({ amplitude: 1, offset: -0.5 });
    within(scopeOf(b.run(), osc).channels[0].measurements!.peak, 1.5, 3e-3, 'peak');
  });
});

describe('persistence of the scope', () => {
  const display = (amplitude: number, timeDiv = 5e-4): ScopeDisplay => {
    const { b, osc } = sine({ amplitude }, { timeDiv });
    return scopeOf(b.run(), osc);
  };

  it('keeps nothing when it is off', () => {
    assert.deepEqual(keepScreens([], display(1), 'off'), []);
  });

  it('keeps each screen that differs, and the one before the present one is a ghost', () => {
    let frames: ScopeGhost[] = [];
    const first = display(1);
    frames = keepScreens(frames, first, 'short');
    assert.equal(frames.length, 1);
    assert.equal(withGhosts(first, frames), first);
    const second = display(2);
    frames = keepScreens(frames, second, 'short');
    assert.equal(frames.length, 2);
    const shown = withGhosts(second, frames);
    assert.equal(shown.ghosts?.length, 1);
    // The ghost is the 1 V screen: its peak is 1 V.
    const ghost = shown.ghosts![0]!.channels[0]!;
    within(Math.max(...ghost.filter((v): v is number => v !== null)), 1, 3e-3, 'ghost peak');
  });

  it('does not stack a screen that is the same as the last', () => {
    let frames: ScopeGhost[] = [];
    const first = display(1);
    frames = keepScreens(frames, first, 'long');
    frames = keepScreens(frames, first, 'long');
    assert.equal(frames.length, 1);
  });

  it('keeps at most the depth of earlier screens, and the setting says how many', () => {
    assert.deepEqual(PERSISTENCE_DEPTH, { off: 0, short: 4, long: 12 });
    let frames: ScopeGhost[] = [];
    for (let k = 1; k <= 9; k += 1) frames = keepScreens(frames, display(k / 4), 'short');
    // The present screen and four before it.
    assert.equal(frames.length, 5);
    assert.equal(withGhosts(display(9 / 4), frames).ghosts?.length, 4);
  });

  it('starts again when the time base changes, because the screens would not line up', () => {
    let frames: ScopeGhost[] = [];
    frames = keepScreens(frames, display(1), 'short');
    frames = keepScreens(frames, display(2), 'short');
    frames = keepScreens(frames, display(2, 1e-3), 'short');
    assert.equal(frames.length, 1);
    assert.equal(frames[0]!.timeDiv, 1e-3);
  });

  it('draws a ghost as the path of the volts at the scale of the channel now', () => {
    const half = samplesPath([0, 1, null, 2], { scale: 1, position: 0 });
    assert.equal(half, 'M0 4L0.01 3M0.03 2');
    const scaled = samplesPath([0, 1], { scale: 0.5, position: 1 });
    assert.equal(scaled, 'M0 3L0.01 1');
  });
});

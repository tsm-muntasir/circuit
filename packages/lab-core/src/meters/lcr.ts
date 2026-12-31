import { ZERO, div, sub } from '@eee/circuit-engine';
import type { Complex } from '@eee/circuit-engine';
import type { NetResolution } from '../connectivity.ts';
import type { BenchDocument, PlacedInstrument } from '../document.ts';
import { solvePhasors } from '../dynamic.ts';
import { compile, islandCircuits } from '../netlist.ts';
import type { SimState } from '../netlist.ts';
import type { SimFinding } from '../simulate.ts';
import type { LcrWiring } from './compile.ts';
import { withUnit } from './format.ts';
import { LCR_MODEL, lcrPanel } from './model.ts';

/**
 * The LCR meter (docs/INSTRUMENTS.md). It puts a sine of 1 V RMS behind a resistor on the unknown, as a bridge-less
 * impedance meter does, and measures the voltage across the unknown and the current through that resistor. Both are read
 * from the phasor solution of the circuit at the test frequency, so the unknown can be anything that has an impedance: one
 * part, or a network. The impedance is the voltage over the current, and the inductance, capacitance and resistance
 * follow from it by the formulas of the series or the parallel equivalent circuit. The meter measures a circuit that has no
 * source of its own. It is in the netlist only in the solve that measures with it, so it does not disturb any other reading.
 */

export interface LcrDisplay {
  kind: 'lcr';
  /**
   * `idle`: a lead is not in a jack. `open`: nothing for the current to go through. `short`: next to no impedance.
   * `energised`: the circuit has a source of its own. `failed`: the solver did not accept the circuit.
   */
  state: 'idle' | 'ok' | 'open' | 'short' | 'energised' | 'failed';
  /** What it shows: the function, and whether the meter chose it. */
  function: 'R' | 'L' | 'C';
  auto: boolean;
  circuit: 'series' | 'parallel';
  frequency: number;
  value?: number;
  unit: 'Ω' | 'H' | 'F';
  text: string;
  /** |Z| in ohms and the phase of the voltage ahead of the current, in degrees. */
  impedance?: number;
  phase?: number;
  /** The series resistance (the real part of Z) and the reactance (the imaginary part), in ohms. */
  resistance?: number;
  reactance?: number;
  /** The dissipation factor and the quality factor of the part, from the series equivalent. */
  dissipation?: number;
  quality?: number;
  /** The resistor in series with the test source, which is the range. */
  rangeOhms: number;
  /** The accuracy stated at this impedance, in percent of the reading, and whether it is inside the band it is given for. */
  accuracyPercent: number;
  inBand: boolean;
  accuracyApplied: boolean;
  unverified: boolean;
  message?: string;
}

/** The resistor the first solve measures with: the middle of the ranges. */
const MIDDLE_RANGE: number = LCR_MODEL.rangeResistances[2]!;

const isSource = (type: string): boolean =>
  type === 'dc_voltage' || type === 'dc_current' || type === 'ac_voltage' || type === 'ac_current';

interface Measured {
  state: 'ok' | 'energised' | 'failed' | 'open';
  z?: Complex;
  verified?: boolean;
  message?: string;
}

interface Context {
  doc: BenchDocument;
  nets: NetResolution;
  state: SimState;
  accuracy: boolean;
}

/** One solve of the meter with a given resistor in series with its source. */
function measureAt(instrument: PlacedInstrument, ohms: number, ctx: Context): Measured {
  const panel = lcrPanel(instrument);
  const compiled = compile(ctx.doc, ctx.nets, ctx.state, {
    analysis: 'dynamic',
    lcr: { id: instrument.id, ohms },
  });
  const wiring = compiled.lcrs.get(instrument.id);
  if (wiring?.source === undefined || wiring.seriesResistor === undefined) return { state: 'open' };
  const built = islandCircuits(compiled, ctx.nets);
  const index = built.islandOf.get(wiring.hi);
  if (index === undefined) return { state: 'open' };
  const entry = built.islands[index]!;
  // A source in the circuit other than the meter's own: the meter would be measuring what it is connected to, not a part.
  if (entry.circuit.elements.some((e) => isSource(e.type) && e.id !== wiring.source)) {
    return { state: 'energised' };
  }
  const solved = solvePhasors(entry.circuit, panel.frequency);
  if (!solved.ok) {
    return { state: 'failed', message: solved.diagnostics.map((d) => d.message).join(' ') };
  }
  const at = (node: string): Complex => {
    const name = entry.names.get(node);
    return name === undefined ? ZERO : (solved.result.nodeVoltages[name] ?? ZERO);
  };
  const hi = at(wiring.hi);
  const lo = at(wiring.lo);
  const inner = at(`x:${instrument.ref}.s`);
  // The current into the unknown is the drop across the series resistor over its resistance.
  const current = div(sub(inner, hi), { re: ohms, im: 0 });
  const volts = sub(hi, lo);
  if (Math.hypot(current.re, current.im) < 1e-18) {
    return { state: 'open', verified: solved.result.verification.verified };
  }
  return {
    state: 'ok',
    z: div(volts, current),
    verified: solved.result.verification.verified,
  };
}

/** The range resistor nearest to an impedance on a logarithmic scale. */
function rangeFor(z: number): number {
  const list = LCR_MODEL.rangeResistances;
  if (!Number.isFinite(z) || z <= 0) return list[list.length - 1]!;
  return list.reduce((best, r) =>
    Math.abs(Math.log(r / z)) < Math.abs(Math.log(best / z)) ? r : best,
  );
}

export function lcrDisplay(
  instrument: PlacedInstrument,
  wiring: LcrWiring,
  ctx: Context,
): { display: LcrDisplay; findings: SimFinding[] } {
  const panel = lcrPanel(instrument);
  const objects = [{ kind: 'instrument' as const, id: instrument.id }];
  const ref = instrument.ref;
  const findings: SimFinding[] = [];
  const base: LcrDisplay = {
    kind: 'lcr',
    state: 'idle',
    function: panel.function === 'auto' ? 'R' : panel.function,
    auto: panel.function === 'auto',
    circuit: panel.circuit,
    frequency: panel.frequency,
    unit: 'Ω',
    text: '----',
    rangeOhms: MIDDLE_RANGE,
    accuracyPercent: LCR_MODEL.percent,
    inBand: true,
    accuracyApplied: ctx.accuracy,
    unverified: false,
  };
  if (!wiring.connected) return { display: base, findings };
  if (wiring.hi === wiring.lo) {
    return {
      display: {
        ...base,
        state: 'short',
        impedance: 0,
        text: withUnit(0, 'Ω', LCR_MODEL.digits),
        value: 0,
      },
      findings,
    };
  }

  // The first solve, on a middle range, says what the unknown is about; the second is on the range that suits it.
  const guess = MIDDLE_RANGE;
  const first = measureAt(instrument, guess, ctx);
  let measured = first;
  let rangeOhms: number = guess;
  if (first.state === 'ok' && first.z !== undefined) {
    rangeOhms = rangeFor(Math.hypot(first.z.re, first.z.im));
    if (rangeOhms !== guess) measured = measureAt(instrument, rangeOhms, ctx);
  }
  const common = { ...base, rangeOhms, unverified: measured.verified === false };
  if (measured.state === 'energised') {
    findings.push({ code: 'LCR_ENERGISED', severity: 'warning', objects, params: { ref } });
    return { display: { ...common, state: 'energised' }, findings };
  }
  if (measured.state === 'failed') {
    return {
      display: {
        ...common,
        state: 'failed',
        ...(measured.message !== undefined && { message: measured.message }),
      },
      findings,
    };
  }
  if (measured.state === 'open' || measured.z === undefined) {
    return { display: { ...common, state: 'open' }, findings };
  }

  const z = measured.z;
  const magnitude = Math.hypot(z.re, z.im);
  if (magnitude > LCR_MODEL.showTo) return { display: { ...common, state: 'open' }, findings };
  if (magnitude < LCR_MODEL.showFrom) {
    return {
      display: { ...common, state: 'short', impedance: magnitude, value: 0, text: '0.000 mΩ' },
      findings,
    };
  }

  const omega = 2 * Math.PI * panel.frequency;
  const phase = (Math.atan2(z.im, z.re) * 180) / Math.PI;
  const resistance = z.re;
  const reactance = z.im;
  const function_: 'R' | 'L' | 'C' =
    panel.function !== 'auto'
      ? panel.function
      : Math.abs(phase) <= LCR_MODEL.resistiveBand
        ? 'R'
        : phase > 0
          ? 'L'
          : 'C';

  // The admittance of the parallel equivalent: Y = 1 / Z.
  const y = div({ re: 1, im: 0 }, z);
  let value: number;
  if (function_ === 'R')
    value = panel.circuit === 'series' ? resistance : y.re > 0 ? 1 / y.re : Infinity;
  else if (function_ === 'L')
    value = panel.circuit === 'series' ? reactance / omega : -1 / (omega * y.im);
  else value = panel.circuit === 'series' ? -1 / (omega * reactance) : y.im / omega;

  const inBand = magnitude >= LCR_MODEL.accurateFrom && magnitude <= LCR_MODEL.accurateTo;
  const accuracyPercent = inBand ? LCR_MODEL.percent : LCR_MODEL.percentOutside;
  const shownValue = ctx.accuracy ? value * (1 + accuracyPercent / 100) : value;
  const unit = function_ === 'R' ? 'Ω' : function_ === 'L' ? 'H' : 'F';
  if (!inBand) {
    findings.push({
      code: 'LCR_OUT_OF_RANGE',
      severity: 'info',
      objects,
      params: { ref, ohms: magnitude, from: LCR_MODEL.accurateFrom, to: LCR_MODEL.accurateTo },
    });
  }
  return {
    display: {
      ...common,
      state: 'ok',
      function: function_,
      value,
      unit,
      text: Number.isFinite(shownValue) ? withUnit(shownValue, unit, LCR_MODEL.digits) : 'OL',
      impedance: magnitude,
      phase,
      resistance,
      reactance,
      ...(reactance !== 0 && { dissipation: Math.abs(resistance / reactance) }),
      ...(resistance !== 0 && { quality: Math.abs(reactance / resistance) }),
      accuracyPercent,
      inBand,
    },
    findings,
  };
}

import type { NetResolution } from '../connectivity.ts';
import type { BenchDocument, PlacedInstrument } from '../document.ts';
import { compile, islandFor, other, solveCompiled, between } from '../netlist.ts';
import type { Compiled, SimState, Solved } from '../netlist.ts';
import { DMM_MODEL } from '../instruments.ts';
import type { SimFinding } from '../simulate.ts';
import type { AnalogWiring } from './compile.ts';
import {
  ANALOG_MODEL,
  aamPanel,
  ammeterOhms,
  avmPanel,
  classError,
  pointerOf,
  readStep,
  voltmeterOhms,
} from './model.ts';

/**
 * The analog voltmeter and ammeter (docs/INSTRUMENTS.md): a moving-coil movement with a pointer. The reading is the
 * solved voltage across the meter (or the current through its shunt) as the pointer takes it: no further than its
 * stops, to a fifth of a division, and, with the bench set to show the stated accuracy, off by the class error. A
 * voltmeter is a resistor of range times sensitivity across its terminals, so the circuit sees its loading, and the
 * display says how much that moved the voltage. An ammeter is a shunt, so the display says what it dropped.
 */

export interface AnalogDisplay {
  kind: 'analog';
  quantity: 'voltage' | 'current';
  /** `idle`: no lead is in a jack. `ok`: a pointer position. */
  state: 'idle' | 'ok';
  /** The range, and so the value at the end of the scale, in volts or amperes. */
  range: number;
  /** Volts or amperes as solved: the sign is the direction the pointer wants to go. */
  value: number;
  /** What a person reads off the scale: the pointer position to a fifth of a division. */
  shown: number;
  /** The position of the pointer as a fraction of the scale, between the stops. */
  pointer: number;
  unit: 'V' | 'A';
  /** The reading with the unit of the range: `4.88 V`, `9.95 mA`. */
  text: string;
  /** The reading is past the end of the scale, so the pointer is against its stop. */
  overRange: boolean;
  /** The pointer is against the pin at zero: the leads are the wrong way round. */
  reversed: boolean;
  /** The resistance the meter is on this range, in ohms. */
  ohms: number;
  /** The accuracy: the class, in percent of full scale, and the error it allows on this range. */
  classPercent: number;
  error: number;
  /** An ammeter: the voltage across the meter at the current. */
  burden?: number;
  /** A voltmeter: what the voltage was without the meter, and how far the meter pulled it down, in percent of that. */
  unloaded?: number;
  loadingPercent?: number;
  accuracyApplied: boolean;
  unverified: boolean;
}

/** The unit of a range, and how many of it make one ampere or volt: `mA` for a range of 10 mA. */
export function analogScale(
  quantity: 'voltage' | 'current',
  range: number,
): { factor: number; unit: string } {
  if (quantity === 'voltage') return { factor: 1, unit: 'V' };
  if (range >= 1) return { factor: 1, unit: 'A' };
  if (range >= 1e-3) return { factor: 1e3, unit: 'mA' };
  return { factor: 1e6, unit: 'µA' };
}

/** A value to the nearest multiple of a step (the scale's fifth of a division, which is not a power of ten). */
export const roundToDivision = (value: number, step: number): number =>
  Number((Math.round(value / step) * step).toPrecision(12));

/** The decimals that tell the multiples of a step apart. */
const decimalsFor = (step: number): number => Math.max(0, Math.ceil(-Math.log10(step) - 1e-9));

export function analogText(quantity: 'voltage' | 'current', range: number, shown: number): string {
  const { factor, unit } = analogScale(quantity, range);
  const step = readStep(range) * factor;
  return `${(shown * factor).toFixed(decimalsFor(step))} ${unit}`;
}

interface Context {
  doc: BenchDocument;
  compiled: Compiled;
  solved: Solved;
  first: { compiled: Compiled; solved: Solved; state: SimState };
  state: SimState;
  nets: NetResolution;
  accuracy: boolean;
}

export function analogDisplay(
  instrument: PlacedInstrument,
  wiring: AnalogWiring,
  ctx: Context,
): { display: AnalogDisplay; findings: SimFinding[] } {
  const voltage = wiring.kind === 'avm';
  const panel = voltage ? avmPanel(instrument) : aamPanel(instrument);
  const range = panel.range;
  const ohms = voltage ? voltmeterOhms(panel) : ammeterOhms(panel);
  const quantity = voltage ? 'voltage' : 'current';
  const unit = voltage ? 'V' : 'A';
  const objects = [{ kind: 'instrument' as const, id: instrument.id }];
  const ref = instrument.ref;
  const findings: SimFinding[] = [];

  // What the meter reads: the volts across it, or the amperes through its shunt (+ to -).
  let value = 0;
  let unverified = false;
  if (wiring.connected && wiring.element !== undefined) {
    const island = islandFor(ctx.solved, wiring.plus);
    if (voltage) value = between(ctx.solved, wiring.plus, wiring.minus) ?? 0;
    else value = island?.elements.get(wiring.element)?.current ?? 0;
    unverified =
      island !== undefined && island.result.status === 'ok' && !island.result.verification.verified;
  }

  const offset = ctx.accuracy ? (value < 0 ? -1 : 1) * classError(range) : 0;
  const fraction = pointerOf(value + offset, range);
  const clamped = fraction * range;
  const shown = roundToDivision(clamped, readStep(range));
  const overRange = value > range * (1 + 1e-9);
  const reversed = value < -1e-12 && wiring.connected;

  const display: AnalogDisplay = {
    kind: 'analog',
    quantity,
    state: wiring.connected ? 'ok' : 'idle',
    range,
    value,
    shown,
    pointer: fraction,
    unit,
    text: analogText(quantity, range, shown),
    overRange,
    reversed,
    ohms,
    classPercent: ANALOG_MODEL.classPercent,
    error: classError(range),
    accuracyApplied: ctx.accuracy,
    unverified,
  };
  if (!wiring.connected) return { display, findings };

  if (!voltage) display.burden = Math.abs(value) * ohms;

  if (reversed) {
    findings.push({
      code: 'ANALOG_REVERSED',
      severity: 'warning',
      objects,
      params: { ref, quantity, value },
    });
  }
  if (overRange) {
    findings.push({
      code: 'RANGE_EXCEEDED',
      severity: 'info',
      objects,
      params: { ref, value, fullScale: range, unit },
    });
  }

  if (voltage && wiring.element !== undefined) {
    // A voltmeter that is the only thing on each side of its probe points is in the middle of a branch.
    const a = other(ctx.compiled, wiring.plus, instrument.id);
    const b = other(ctx.compiled, wiring.minus, instrument.id);
    if (a.size === 1 && b.size === 1 && [...a][0] !== [...b][0]) {
      findings.push({
        code: 'VOLTMETER_IN_SERIES',
        severity: 'warning',
        objects,
        params: { ref, reading: value },
      });
    }
    // What the circuit shows without the meter, and what the meter did to it.
    const bare = compile(ctx.doc, ctx.nets, ctx.state, { withoutShunt: new Set([instrument.id]) });
    const open = between(solveCompiled(bare, ctx.nets), wiring.plus, wiring.minus);
    if (open !== undefined) {
      display.unloaded = open;
      if (Math.abs(open) > 1e-9) display.loadingPercent = (100 * (value - open)) / Math.abs(open);
    }
  }

  // An ammeter with next to nothing between its probe points is across a source: a short circuit through its shunt.
  if (!voltage && wiring.element !== undefined) {
    const element = ctx.first.compiled.analogs.get(instrument.id)?.element;
    const current =
      element === undefined
        ? undefined
        : islandFor(ctx.first.solved, wiring.plus)?.elements.get(element)?.current;
    if (element !== undefined && current !== undefined && Math.abs(current) > 1e-12) {
      const bare = compile(ctx.doc, ctx.nets, ctx.first.state, {
        withoutShunt: new Set([instrument.id]),
      });
      const open = between(solveCompiled(bare, ctx.nets), wiring.plus, wiring.minus);
      if (open !== undefined) {
        const resistance = Math.abs(open) / Math.abs(current) - ohms;
        if (resistance <= DMM_MODEL.parallelFactor * ohms) {
          findings.push({
            code: 'AMMETER_IN_PARALLEL',
            severity: 'warning',
            objects,
            params: {
              ref,
              current: Math.abs(current),
              volts: Math.abs(open),
              ohms: Math.max(0, resistance),
            },
          });
        }
      }
    }
  }
  return { display, findings };
}

import { PSU_SPEC, objectDef } from './catalogue.ts';
import type { DmmMode } from './catalogue.ts';
import type { PlacedInstrument } from './document.ts';

/**
 * What the bench supply and the digital multimeter are, as data (docs/virtual-lab/03 sections 1 and 2). The numbers
 * are the default specification of a teaching-grade bench. The compiler reads them to build the electrical model, and
 * the readings are rounded to them last.
 */

export const PSU_MODEL = {
  maxVoltage: PSU_SPEC.maxVoltage,
  maxCurrent: PSU_SPEC.maxCurrent,
  /** The output resistance in constant-voltage mode. */
  outputResistance: 0.01,
  /** The conductance across the output in constant-current mode. */
  shuntConductance: 1e-6,
  voltageStep: 0.01,
  currentStep: 0.001,
  /** How far the current may pass the limit, relative, before the supply is called limiting. */
  limitTolerance: 1e-6,
} as const;

export interface Range {
  /** The most it reads, in the base unit of the quantity (volts, amperes, ohms). */
  fullScale: number;
  /** The smallest step of the display. The reading is rounded to it. */
  step: number;
}

const range = (fullScale: number, step: number): Range => ({ fullScale, step });

/** The stated accuracy of the multimeter, ±(percent of reading + counts), as a display limit (docs/virtual-lab/03 section 2.2). */
export const DMM_ACCURACY = { percent: 0.5, counts: 2 } as const;

export const DMM_MODEL = {
  voltageRanges: [
    range(0.4, 1e-4),
    range(4, 1e-3),
    range(40, 1e-2),
    range(400, 1e-1),
    range(600, 1),
  ],
  /** The input resistance on the 400 mV range, and on all the others. */
  inputResistanceLow: 1e9,
  inputResistance: 1e7,
  milliampRanges: [range(0.004, 1e-6), range(0.04, 1e-5), range(0.4, 1e-4)],
  milliampShunt: 1,
  milliampFuse: 0.4,
  ampRanges: [range(10, 1e-3)],
  ampShunt: 0.01,
  ampFuse: 10,
  ohmRanges: [
    range(400, 0.1),
    range(4e3, 1),
    range(4e4, 10),
    range(4e5, 100),
    range(4e6, 1e3),
    range(4e7, 1e4),
  ],
  /** The voltage across the unknown at full scale, on every ohms range. */
  ohmFullScaleVolts: 0.4,
  continuityRange: range(400, 0.1),
  continuityCurrent: 1e-3,
  continuityThreshold: 50,
  /** An ammeter whose probe points have this much resistance or less between them is across a source. */
  parallelFactor: 2,
} as const;

/** The test current of an ohms range: full scale 0.4 V across the range. */
export const ohmTestCurrent = (index: number): number =>
  DMM_MODEL.ohmFullScaleVolts / DMM_MODEL.ohmRanges[index]!.fullScale;

export type Fuse = 'fuseMa' | 'fuseA';

/** The panel of a supply with the defaults filled in, so an older file still reads. */
export interface PsuPanel {
  power: boolean;
  output: boolean;
  /** The overcurrent trip: at its limit the supply switches its output off and shows PROT. */
  protect: boolean;
  tripped: boolean;
  voltage: number;
  currentLimit: number;
}

export interface DmmPanel {
  mode: DmmMode;
  /** `auto`, or the index of the fixed range. */
  range: 'auto' | number;
  fuseMa: 'ok' | 'blown';
  fuseA: 'ok' | 'blown';
}

function valueOf<T extends number | string | boolean>(
  instrument: PlacedInstrument,
  key: string,
  fallback: T,
): T {
  const stored = instrument.panel[key];
  if (typeof stored === typeof fallback) return stored as T;
  const def = objectDef(instrument.type)?.params.find((p) => p.key === key);
  return def !== undefined && typeof def.default === typeof fallback
    ? (def.default as T)
    : fallback;
}

export function psuPanel(instrument: PlacedInstrument): PsuPanel {
  return {
    power: valueOf(instrument, 'power', false),
    output: valueOf(instrument, 'output', false),
    protect: valueOf(instrument, 'protect', false),
    tripped: valueOf(instrument, 'tripped', false),
    voltage: valueOf(instrument, 'voltage', 5),
    currentLimit: valueOf(instrument, 'currentLimit', 1),
  };
}

export function dmmPanel(instrument: PlacedInstrument): DmmPanel {
  const mode = valueOf<string>(instrument, 'mode', 'vdc');
  const chosen = valueOf<string>(instrument, 'range', 'auto');
  const fuse = (key: string): 'ok' | 'blown' =>
    valueOf<string>(instrument, key, 'ok') === 'blown' ? 'blown' : 'ok';
  return {
    mode: (['off', 'vdc', 'madc', 'adc', 'ohm', 'cont'] as const).includes(mode as DmmMode)
      ? (mode as DmmMode)
      : 'vdc',
    range: chosen === 'auto' ? 'auto' : Number(chosen),
    fuseMa: fuse('fuseMa'),
    fuseA: fuse('fuseA'),
  };
}

/** The ranges a selector position offers, for choosing and for rounding. */
export function rangesOf(mode: DmmMode): readonly Range[] {
  switch (mode) {
    case 'vdc':
      return DMM_MODEL.voltageRanges;
    case 'madc':
      return DMM_MODEL.milliampRanges;
    case 'adc':
      return DMM_MODEL.ampRanges;
    case 'ohm':
      return DMM_MODEL.ohmRanges;
    case 'cont':
      return [DMM_MODEL.continuityRange];
    case 'off':
      return [];
  }
}

/** The smallest range that holds the value, or undefined when none does. */
export function autoRange(ranges: readonly Range[], value: number): number | undefined {
  const index = ranges.findIndex((r) => Math.abs(value) <= r.fullScale);
  return index === -1 ? undefined : index;
}

/** The value rounded to the step of its range: what the last digit of the display can say. */
export function roundToStep(value: number, step: number): number {
  const rounded = Math.round(value / step + 1e-9 * Math.sign(value)) * step;
  // Remove the noise of the multiplication, so 0.1 × 3 shows as 0.3.
  const decimals = Math.max(0, Math.round(-Math.log10(step)));
  return Number(rounded.toFixed(decimals));
}

/** The digits after the point on a range. */
export const decimalsOf = (step: number): number => Math.max(0, Math.round(-Math.log10(step)));

const PREFIXES: readonly [number, string][] = [
  [1e6, 'M'],
  [1e3, 'k'],
  [1, ''],
];

/** The number on the screen and the unit beside it, for a value already rounded to its step. */
export function formatReading(
  shown: number,
  step: number,
  unit: 'V' | 'A' | 'Ω',
  scale: 'milli' | 'base' | 'ohm',
): { text: string; unit: string } {
  if (scale === 'milli') {
    return { text: (shown * 1000).toFixed(decimalsOf(step * 1000)), unit: `m${unit}` };
  }
  if (scale === 'ohm') {
    const magnitude = Math.abs(shown);
    const [factor, prefix] = PREFIXES.find(([f]) => magnitude >= f) ?? PREFIXES[2]!;
    return { text: (shown / factor).toFixed(decimalsOf(step / factor)), unit: `${prefix}${unit}` };
  }
  return { text: shown.toFixed(decimalsOf(step)), unit };
}

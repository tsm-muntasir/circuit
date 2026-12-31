import { DMM_MODES, FGEN_SHAPES, PSU_SPEC, objectDef } from './catalogue.ts';
import type { DmmMode, FgenShape } from './catalogue.ts';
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

/** The stated accuracy of the AC functions, and the band it is stated for (docs/virtual-lab/03 section 5). */
export const DMM_ACCURACY_AC = { percent: 1, counts: 3, minHz: 40, maxHz: 1000 } as const;

export const DMM_MODEL = {
  /** The AC volts ranges. The meter reads the true RMS of the AC part, and its input is the same 10 megohm. */
  acVoltageRanges: [range(4, 1e-3), range(40, 1e-2), range(400, 1e-1), range(600, 1)],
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
  /** The diode test: a source of this open-circuit voltage behind a resistance, 1 mA at the forward drop of a silicon diode. */
  diodeOpenVolts: 2.8,
  diodeResistance: 2200,
  /** At or above this the display shows OL: the diode is reverse biased or there is none. */
  diodeOverload: 2.7,
  diodeRange: range(4, 1e-3),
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

export function valueOf<T extends number | string | boolean>(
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
    mode: (DMM_MODES as readonly string[]).includes(mode) ? (mode as DmmMode) : 'vdc',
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
    case 'vac':
      return DMM_MODEL.acVoltageRanges;
    case 'madc':
    case 'maac':
      return DMM_MODEL.milliampRanges;
    case 'adc':
    case 'aac':
      return DMM_MODEL.ampRanges;
    case 'ohm':
      return DMM_MODEL.ohmRanges;
    case 'cont':
      return [DMM_MODEL.continuityRange];
    case 'diode':
      return [DMM_MODEL.diodeRange];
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

// ---------------------------------------------------------------------------------------------------------------
// Function generator and oscilloscope (docs/virtual-lab/03 sections 3 and 4)

export const FGEN_MODEL = {
  /** The output impedance, in series with the source, unless the panel says another. */
  outputResistance: 50,
  /** The most the open circuit can be, in volts peak: an amplitude set for a load that needs more than this is limited. */
  maxOpenCircuit: 20,
  /** The load a generator set to a load of 50 ohm takes its amplitude for. */
  matchedLoad: 50,
  /** The most the amplitude and the offset can be, and the range of the frequency. */
  maxAmplitude: 5,
  maxOffset: 5,
  minHz: 1,
  maxHz: 5e6,
} as const;

export interface FgenPanel {
  output: boolean;
  shape: FgenShape;
  frequency: number;
  /** Peak, as set. With the load setting at 50 ohm the open-circuit peak is twice it. */
  amplitude: number;
  offset: number;
  /** Percent of the cycle. */
  duty: number;
  load: 'highz' | '50ohm';
  /** The resistance in series with the source, in ohms. */
  outputImpedance: number;
}

const FGEN_IMPEDANCE_OHMS: Readonly<Record<string, number>> = { '50': 50, '75': 75, '600': 600 };

export function fgenPanel(instrument: PlacedInstrument): FgenPanel {
  const shape = valueOf<string>(instrument, 'shape', 'sine');
  const load = valueOf<string>(instrument, 'load', 'highz');
  return {
    output: valueOf(instrument, 'output', false),
    shape: (FGEN_SHAPES as readonly string[]).includes(shape) ? (shape as FgenShape) : 'sine',
    frequency: valueOf(instrument, 'frequency', 1000),
    amplitude: valueOf(instrument, 'amplitude', 1),
    offset: valueOf(instrument, 'offset', 0),
    duty: valueOf(instrument, 'duty', 50),
    load: load === '50ohm' ? '50ohm' : 'highz',
    outputImpedance:
      FGEN_IMPEDANCE_OHMS[valueOf<string>(instrument, 'outputImpedance', '50')] ?? 50,
  };
}

/**
 * The peak of the open circuit. The amplitude is what is set, for the load the panel says: into a high impedance it is the
 * open circuit itself, and into 50 ohm the generator makes the open circuit that gives the amplitude across that load through
 * its own output impedance, (Rout + 50) / 50 times as much. What the generator cannot make is limited, and says so.
 */
export function fgenOpenCircuit(panel: FgenPanel): { peak: number; limited: boolean } {
  const wanted =
    panel.amplitude *
    (panel.load === '50ohm'
      ? (panel.outputImpedance + FGEN_MODEL.matchedLoad) / FGEN_MODEL.matchedLoad
      : 1);
  return {
    peak: Math.min(wanted, FGEN_MODEL.maxOpenCircuit),
    limited: wanted > FGEN_MODEL.maxOpenCircuit,
  };
}

/**
 * The source of the generator as the engine's AC source describes it. The amplitude is the peak of the open circuit,
 * as on a real generator. The phase is chosen so that every shape but the sawtooth and the pulse starts at its offset,
 * rising: the engine's sine is a cosine, so the sine and the triangle start a quarter cycle in, and the sawtooth
 * half a cycle in.
 */
export function fgenSource(panel: FgenPanel): {
  shape: FgenShape;
  amplitude: number;
  frequency: number;
  phase: number;
  dcOffset: number;
  duty: number;
} {
  const phase = { sine: -90, triangle: -90, sawtooth: 180, square: 0, pulse: 0 }[panel.shape];
  return {
    shape: panel.shape,
    amplitude: fgenOpenCircuit(panel).peak,
    frequency: panel.frequency,
    phase,
    dcOffset: panel.offset,
    duty: panel.duty,
  };
}

/** The mean of the waveform: what a DC meter reads and what the DC solution of the bench uses. */
export function fgenMean(panel: FgenPanel): number {
  const { shape, amplitude, dcOffset, duty } = fgenSource(panel);
  const d = duty / 100;
  switch (shape) {
    case 'square':
      return dcOffset + amplitude * (2 * d - 1);
    case 'pulse':
      return dcOffset + amplitude * d;
    default:
      return dcOffset;
  }
}

export const SCOPE_MODEL = {
  horizontalDivisions: 10,
  verticalDivisions: 8,
  /** The samples across one division. The record is 1000 samples across the screen. */
  samplesPerDivision: 100,
  /** The input of a channel with a 1x probe, and with a 10x probe. */
  probe1x: { resistance: 1e6, capacitance: 15e-12, factor: 1 },
  probe10x: { resistance: 1e7, capacitance: 12e-12, factor: 10 },
  /** The series capacitor of AC coupling: its corner is about 16 Hz into 1 megohm. */
  couplingCapacitance: 1e-8,
  /** The most steps the bench is solved in for the screen. A time base or a frequency that needs more is refused. */
  maxSteps: 50_000,
} as const;

export type ScopeChannelKey = 'ch1' | 'ch2';

export interface ScopeChannelPanel {
  on: boolean;
  /** Volts per division, as labelled: with a 10x probe it is the volts at the probe tip. */
  scale: number;
  /** Divisions the zero line is moved up. */
  position: number;
  coupling: 'dc' | 'ac' | 'gnd';
  probe: '1x' | '10x';
}

export interface ScopePanel {
  run: boolean;
  channels: [ScopeChannelPanel, ScopeChannelPanel];
  timeDiv: number;
  /** Divisions the trigger point is moved to the right of the centre of the screen. */
  hPosition: number;
  trigSource: ScopeChannelKey;
  trigSlope: 'rising' | 'falling';
  trigLevel: number;
  trigMode: 'auto' | 'normal' | 'single';
  persistence: 'off' | 'short' | 'long';
  /** `steady`: a circuit with varying sources is run up to its steady state before the screen. `switch-on`: the screen begins as the sources are switched on. */
  startup: 'steady' | 'switch-on';
  cursors: boolean;
  cursorSource: ScopeChannelKey;
  cursorA: number;
  cursorB: number;
}

export function scopePanel(instrument: PlacedInstrument): ScopePanel {
  const channel = (n: 1 | 2): ScopeChannelPanel => {
    const coupling = valueOf<string>(instrument, `ch${n}Coupling`, 'dc');
    return {
      on: valueOf(instrument, `ch${n}On`, n === 1),
      scale: valueOf(instrument, `ch${n}Scale`, 1),
      position: valueOf(instrument, `ch${n}Position`, 0),
      coupling: coupling === 'ac' || coupling === 'gnd' ? coupling : 'dc',
      probe: valueOf<string>(instrument, `ch${n}Probe`, '1x') === '10x' ? '10x' : '1x',
    };
  };
  const source = (key: string): ScopeChannelKey =>
    valueOf<string>(instrument, key, 'ch1') === 'ch2' ? 'ch2' : 'ch1';
  const slope = valueOf<string>(instrument, 'trigSlope', 'rising');
  const mode = valueOf<string>(instrument, 'trigMode', 'auto');
  return {
    run: valueOf(instrument, 'run', true),
    channels: [channel(1), channel(2)],
    timeDiv: valueOf(instrument, 'timeDiv', 1e-3),
    hPosition: valueOf(instrument, 'hPosition', 0),
    trigSource: source('trigSource'),
    trigSlope: slope === 'falling' ? 'falling' : 'rising',
    trigLevel: valueOf(instrument, 'trigLevel', 0),
    trigMode: mode === 'normal' || mode === 'single' ? mode : 'auto',
    persistence: ((p: string) => (p === 'short' || p === 'long' ? p : 'off'))(
      valueOf<string>(instrument, 'persistence', 'off'),
    ),
    startup:
      valueOf<string>(instrument, 'startup', 'steady') === 'switch-on' ? 'switch-on' : 'steady',
    cursors: valueOf(instrument, 'cursors', false),
    cursorSource: source('cursorSource'),
    cursorA: valueOf(instrument, 'cursorA', 3),
    cursorB: valueOf(instrument, 'cursorB', 7),
  };
}

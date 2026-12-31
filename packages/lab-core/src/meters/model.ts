import { valueOf } from '../instruments.ts';
import type { PlacedInstrument } from '../document.ts';

/**
 * The instruments added in Phase 5, as data (docs/INSTRUMENTS.md). The numbers are the specification of a teaching-grade
 * instrument of each kind. The compiler reads them to build the electrical model, and the readings are rounded to them last.
 */

// ---------------------------------------------------------------------------------------------------------------
// Analog voltmeter and ammeter: a moving-coil movement

export const ANALOG_MODEL = {
  /** The accuracy class: the error is this percent of full scale, wherever the pointer is. A class 2.5 meter is a student meter. */
  classPercent: 2.5,
  /** The scale has this many divisions, and a pointer is read to a fifth of one. */
  divisions: 50,
  readFraction: 5,
  /** The pointer stops: it cannot go below this fraction of full scale (against the pin) or above this one. */
  lowStop: -0.04,
  highStop: 1.2,
  /** Voltmeter ranges in volts, and the sensitivities a movement is made with, in ohms per volt. */
  voltRanges: [0.3, 1, 3, 10, 30, 100, 300] as readonly number[],
  sensitivity: { '1k': 1000, '20k': 20000 } as Readonly<Record<string, number>>,
  /** Ammeter ranges in amperes, and the voltage across the meter at full scale, which sets its shunt. */
  ampRanges: [0.0001, 0.001, 0.01, 0.1, 1] as readonly number[],
  fullScaleDrop: 0.05,
} as const;

export interface AnalogPanel {
  range: number;
  /** Voltmeter only: ohms per volt. */
  sensitivity: number;
}

export function avmPanel(instrument: PlacedInstrument): AnalogPanel {
  const range = Number(valueOf<string>(instrument, 'range', '10'));
  const key = valueOf<string>(instrument, 'sensitivity', '20k');
  return {
    range: ANALOG_MODEL.voltRanges.includes(range) ? range : 10,
    sensitivity: ANALOG_MODEL.sensitivity[key] ?? 20000,
  };
}

export function aamPanel(instrument: PlacedInstrument): AnalogPanel {
  const range = Number(valueOf<string>(instrument, 'range', '0.1'));
  return { range: ANALOG_MODEL.ampRanges.includes(range) ? range : 0.1, sensitivity: 0 };
}

/** The resistance of a voltmeter on a range: the range times its sensitivity. */
export const voltmeterOhms = (panel: AnalogPanel): number => panel.range * panel.sensitivity;
/** The resistance of an ammeter on a range: the full-scale drop over the full-scale current. */
export const ammeterOhms = (panel: AnalogPanel): number => ANALOG_MODEL.fullScaleDrop / panel.range;

/** Where the pointer is, as a fraction of the scale, from what it is reading. It cannot pass its stops. */
export const pointerOf = (value: number, fullScale: number): number =>
  Math.min(ANALOG_MODEL.highStop, Math.max(ANALOG_MODEL.lowStop, value / fullScale));

/** What a person can read: the pointer's position to a fifth of a division. */
export const readStep = (fullScale: number): number =>
  fullScale / (ANALOG_MODEL.divisions * ANALOG_MODEL.readFraction);

/** The error that the class allows, in the unit of the reading. */
export const classError = (fullScale: number): number =>
  (ANALOG_MODEL.classPercent / 100) * fullScale;

// ---------------------------------------------------------------------------------------------------------------
// LCR meter

export const LCR_MODEL = {
  /** The test signal, in volts RMS, and the frequencies it can be at. */
  testVolts: 1,
  frequencies: [100, 1000, 10000, 100000] as readonly number[],
  /** The resistance in series with the test source, chosen from the impedance (the range), in ohms. */
  rangeResistances: [10, 100, 1e3, 1e4, 1e5] as readonly number[],
  /** The impedances the meter measures to its stated accuracy, and the least and the most it will show at all. */
  accurateFrom: 1,
  accurateTo: 1e6,
  showFrom: 1e-3,
  showTo: 1e8,
  /** The stated accuracy: percent of reading, inside the accurate band, and outside it. */
  percent: 0.5,
  percentOutside: 2,
  /** Four significant digits are shown. */
  digits: 4,
  /** A phase of this many degrees or fewer from zero reads as a resistor. */
  resistiveBand: 5,
} as const;

export type LcrFunction = 'auto' | 'L' | 'C' | 'R';

export interface LcrPanel {
  frequency: number;
  function: LcrFunction;
  circuit: 'series' | 'parallel';
}

export function lcrPanel(instrument: PlacedInstrument): LcrPanel {
  const f = Number(valueOf<string>(instrument, 'frequency', '1000'));
  const fn = valueOf<string>(instrument, 'function', 'auto');
  return {
    frequency: LCR_MODEL.frequencies.includes(f) ? f : 1000,
    function: fn === 'L' || fn === 'C' || fn === 'R' ? fn : 'auto',
    circuit:
      valueOf<string>(instrument, 'circuit', 'series') === 'parallel' ? 'parallel' : 'series',
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Logic analyzer

export const ANALYZER_MODEL = {
  channels: 8,
  /** Each input is this much to the chassis. */
  inputOhms: 1e6,
  /** The samples across the screen in timing mode: 10 divisions at 100 samples, and the right edge. */
  screenPoints: 1001,
  horizontalDivisions: 10,
  /** The most states the state mode keeps. */
  maxStates: 64,
} as const;

/** A logic level as the analyzer reads it: low, high, or between the thresholds (or not known). */
export type AnalyzerLevel = 'L' | 'H' | 'X';

export interface AnalyzerPanel {
  mode: 'timing' | 'state';
  timeDiv: number;
  low: number;
  high: number;
  trigChannel: number | null;
  trigSlope: 'rising' | 'falling';
  run: boolean;
}

export function analyzerPanel(instrument: PlacedInstrument): AnalyzerPanel {
  const trig = valueOf<string>(instrument, 'trigChannel', 'off');
  return {
    mode: valueOf<string>(instrument, 'mode', 'timing') === 'state' ? 'state' : 'timing',
    timeDiv: valueOf(instrument, 'timeDiv', 1e-3),
    low: valueOf(instrument, 'lowThreshold', 0.8),
    high: valueOf(instrument, 'highThreshold', 2),
    trigChannel: trig === 'off' ? null : Number(trig),
    trigSlope:
      valueOf<string>(instrument, 'trigSlope', 'rising') === 'falling' ? 'falling' : 'rising',
    run: valueOf(instrument, 'run', true),
  };
}

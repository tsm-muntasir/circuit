import type { SchematicDocument } from '@eee/circuit-engine';
import type { DmmMode } from '@eee/lab-core';

/**
 * What an experiment is (docs/virtual-lab/05 section 6). It is data: adding an experiment is adding a file, and no
 * engine or application code changes. The contract test in this package runs every experiment through its own
 * scripted solution, so a published experiment can always be finished.
 */

export type Value = number | string | boolean;

/** A paragraph, a line of mathematics (LaTeX), or a list, as the theory of an experiment is written. */
export type Block =
  | { kind: 'p'; text: string }
  | { kind: 'math'; latex: string }
  | { kind: 'list'; items: readonly string[] };

/**
 * Something that is true or not of the student's bench. Names are the ones printed on the bench: `R1.A` is a lead of a
 * part, `PSU1.POS` and `DMM1.VΩ` are sockets of instruments.
 */
export type Check =
  | { kind: 'partPlaced'; ref: string; on?: 'board' }
  | { kind: 'partValue'; ref: string; key: string; within: readonly [number, number] }
  /** A setting of a part that is a word, or that is exactly a value: the model of a diode, the colour of an LED. */
  | { kind: 'partIs'; ref: string; key: string; value: Value }
  | { kind: 'instrumentPlaced'; ref: string }
  | { kind: 'joined'; a: string; b: string }
  | { kind: 'notJoined'; a: string; b: string }
  | { kind: 'meterMode'; instrument: string; mode: DmmMode }
  | { kind: 'meterJack'; instrument: string; jack: string }
  | { kind: 'setting'; instrument: string; key: string; within: readonly [number, number] }
  /** A setting that is a word: the generator on a square wave, a channel of the scope AC coupled. */
  | { kind: 'settingIs'; instrument: string; key: string; value: Value }
  /** What a scope shows now, between two numbers: a phase of a channel against the other, a frequency. */
  | {
      kind: 'scope';
      instrument: string;
      quantity: ScopeQuantity;
      channel?: 'ch1' | 'ch2';
      within: readonly [number, number];
    }
  | { kind: 'outputEnabled'; instrument: string }
  | { kind: 'recorded'; task: string }
  | { kind: 'all'; checks: readonly Check[] };

/** What the display of an oscilloscope says of a channel (or, for `phase`, of the two). */
export type ScopeQuantity =
  | 'max'
  | 'min'
  | 'peak'
  | 'vpp'
  | 'mean'
  | 'rms'
  | 'frequency'
  | 'period'
  | 'duty'
  | 'riseTime'
  | 'phase';

export interface Step {
  id: string;
  /** What to do, in the imperative. */
  text: string;
  /** Why, so it is not only a recipe. */
  why: string;
  hint?: string;
  /** When this is true of the bench the step is done. */
  done: Check;
}

/** Where a meter has to be for a reading to be the one the task asks for. */
export type Measure =
  /** Across two points. Which way round the probes are does not matter: the sign is not compared. */
  | { kind: 'voltage'; plus: string; minus: string }
  /** In series: one jack on `from`, COM on `to`, or the other way round. */
  | { kind: 'current'; from: string; to: string }
  | { kind: 'resistance'; a: string; b: string }
  /** The multimeter on AC volts across two points: the true RMS of what is there. */
  | { kind: 'acVoltage'; plus: string; minus: string }
  /**
   * What a channel of an oscilloscope measures at a point of the circuit: the probe on `at`, its clip on `ground`. The scope's own
   * measurement of the waveform on the screen, not a multimeter's number.
   */
  | { kind: 'waveform'; channel: 'ch1' | 'ch2'; at: string; ground: string; quantity: WaveQuantity }
  /** The two channels at once: channel 1 at `input`, channel 2 at `output`: the gain (peak to peak over peak to peak), or the phase of 2 ahead of 1. */
  | { kind: 'transfer'; input: string; output: string; ground: string; quantity: 'gain' | 'phase' }
  /**
   * The levels of inputs of a logic analyzer read as one number: channel n is the bit of weight 2^n, high is 1. Each channel is on
   * the point named, the ground clip on `ground`. The reading is a whole number; a level that is neither high nor low is no reading.
   */
  | { kind: 'word'; channels: readonly { channel: number; at: string }[]; ground: string }
  /**
   * What the analyzer in timing mode shows of one input: its frequency, period or duty, or the time from a rising (or falling)
   * edge of the input `from` to the next such edge of this one, the delay of what is between them.
   */
  | {
      kind: 'timing';
      channel: number;
      at: string;
      ground: string;
      quantity: LogicQuantity;
      from?: { channel: number; at: string };
    };

/**
 * `riseDelay`: from a rise of `from` to the next rise of the input; `fallDelay` from a fall to a fall; `fallRiseDelay` from a fall of
 * `from` to the next rise of the input (a flip-flop that acts on the falling edge); `riseFallDelay` from a rise to a fall.
 */
export type LogicQuantity =
  'frequency' | 'period' | 'duty' | 'riseDelay' | 'fallDelay' | 'fallRiseDelay' | 'riseFallDelay';

/** The measurements of the scope that a task can ask for. */
export type WaveQuantity =
  'max' | 'min' | 'peak' | 'vpp' | 'mean' | 'rms' | 'frequency' | 'period' | 'duty' | 'riseTime';

export type TaskUnit = 'V' | 'A' | 'Ω' | 'Hz' | 's' | '°' | '';

export interface Tolerance {
  relative?: number;
  absolute?: number;
}

export interface Task {
  id: string;
  label: string;
  instrument: string;
  measure: Measure;
  /** An expression over the reference solution: `v('R1.A','R1.B')`, `i('R1')`, `r('R1')`. */
  /**
   * What the reading should be. For a multimeter on DC it is an expression over the solved reference. For a reading of a waveform, or
   * of AC volts, it is a closed form (docs/AC_LAB.md): the experiment's own equations, in the functions of `acFns.ts`, that do not
   * call the engine.
   */
  expected: string;
  /** Element values to set in the reference for this task, by reference id: the supply that was set to 3 V. */
  with?: Readonly<Record<string, number>>;
  unit: TaskUnit;
  /** The sign is part of the reading: a phase that lags is not one that leads. */
  signed?: boolean;
  tolerance: Tolerance;
  /** What has to be set before the reading means anything, said in words and as checks. */
  setup?: string;
  requires?: readonly Check[];
}

/** One cell of the observation table. */
export type Cell =
  | { kind: 'text'; text: string }
  | { kind: 'task'; task: string }
  | { kind: 'expected'; task: string }
  | { kind: 'error'; task: string }
  | { kind: 'formula'; formula: string; unit: string; digits?: number };

export interface Column {
  id: string;
  label: string;
  unit?: string;
}

export interface Row {
  label: string;
  cells: Readonly<Record<string, Cell>>;
}

export interface TableSpec {
  title: string;
  columns: readonly Column[];
  rows: readonly Row[];
}

export interface Question {
  id: string;
  text: string;
  /** What a good answer says, shown after the report is made. Not used for marks in this release. */
  answer: string;
}

/** A step of the scripted solution. The same steps start an experiment and, in the tests, finish it. */
export type SolutionStep =
  | {
      do: 'part';
      type: string;
      ref: string;
      /** A hole of the breadboard, or nothing to leave it on the table. */
      at?: string;
      x?: number;
      y?: number;
      set?: Readonly<Record<string, Value>>;
    }
  | { do: 'seat'; ref: string; at: string }
  | {
      do: 'instrument';
      type: 'psu' | 'dmm' | 'fgen' | 'scope' | 'mains' | 'la';
      ref: string;
      x?: number;
      y?: number;
      set?: Readonly<Record<string, Value>>;
    }
  | { do: 'set'; ref: string; key: string; value: Value }
  | { do: 'lead'; from: string; to: string; colour?: string }
  | { do: 'unlead'; from: string; to: string }
  | {
      do: 'setting';
      key: 'toleranceMode' | 'contactResistance' | 'instrumentAccuracy' | 'damage';
      value: Value;
    }
  | { do: 'record'; task: string };

export interface Experiment {
  slug: string;
  title: string;
  group: 'basic' | 'theorems' | 'ac' | 'electronics' | 'digital';
  level: 1 | 2 | 3;
  minutes: number;
  objective: string;
  theory: readonly Block[];
  requires: { parts: readonly string[]; instruments: readonly string[] };
  /** The circuit as it is drawn, and, compiled, the ideal circuit that expected values are solved from. */
  diagram: SchematicDocument;
  /**
   * `dc` (the default): the reference is solved at its operating point, and the expected values of readings come from it.
   * `topology`: the circuit has sources that vary and parts that a DC solve does not make sense of (a transformer, a rectifier), so
   * the diagram says only what is joined to what, and the expected values are closed forms.
   */
  reference?: 'dc' | 'topology';
  /** Terminals of the diagram by the name they have on the bench, where they differ: `K1.A1` is `T1.P1`. */
  names?: Readonly<Record<string, string>>;
  /** Reference ids that are an instrument on the bench: `V1` is `PSU1`. */
  bench: Readonly<Record<string, string>>;
  /** False when the experiment is not a circuit to be joined up (the ohmmeter on single resistors). */
  compare?: boolean;
  /** The table the bench starts with, as steps: the instruments and the parts that are on the table. */
  start: readonly SolutionStep[];
  steps: readonly Step[];
  tasks: readonly Task[];
  tables: readonly TableSpec[];
  questions: readonly Question[];
  solution: readonly SolutionStep[];
  /** What should be seen when the circuit works, said before it is built. Part of an AC experiment's sheet. */
  expectedObservations?: readonly string[];
  /** The equations the expected values come from, named. */
  equations?: readonly { label: string; latex: string }[];
  /** How to go from the readings to the result, and what to compare with what. */
  analysis?: readonly Block[];
}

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
  | { kind: 'instrumentPlaced'; ref: string }
  | { kind: 'joined'; a: string; b: string }
  | { kind: 'notJoined'; a: string; b: string }
  | { kind: 'meterMode'; instrument: string; mode: DmmMode }
  | { kind: 'meterJack'; instrument: string; jack: string }
  | { kind: 'setting'; instrument: string; key: string; within: readonly [number, number] }
  | { kind: 'outputEnabled'; instrument: string }
  | { kind: 'recorded'; task: string }
  | { kind: 'all'; checks: readonly Check[] };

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
  | { kind: 'resistance'; a: string; b: string };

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
  expected: string;
  /** Element values to set in the reference for this task, by reference id: the supply that was set to 3 V. */
  with?: Readonly<Record<string, number>>;
  unit: 'V' | 'A' | 'Ω';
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
      type: 'psu' | 'dmm';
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
}

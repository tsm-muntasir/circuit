import type { Check, SolutionStep, Task, TaskUnit, Tolerance } from '../types.ts';

/**
 * What the experiments of the analog laboratory (docs/ANALOG_LAB.md) share: how a supply is set and checked, and the tasks that
 * read a multimeter. The expected value of each is a closed form in the functions of `analogFns.ts`, with `part('R1','resistance')`
 * for the value the student has set, so that a part that is changed gives a reading that is still checked.
 */

export const psuAt = (ref: string, volts: number): Check => ({
  kind: 'setting',
  instrument: ref,
  key: 'voltage',
  within: [volts - 0.006, volts + 0.006],
});

export const setPsu = (ref: string, volts: number): SolutionStep => ({
  do: 'set',
  ref,
  key: 'voltage',
  value: volts,
});

/** The steps that switch a supply on, with the limit of its current where the circuit needs one. */
export const psuOn = (ref: string): SolutionStep[] => [
  { do: 'set', ref, key: 'power', value: true },
  { do: 'set', ref, key: 'output', value: true },
];

export const partIs = (ref: string, key: string, value: number): Check => ({
  kind: 'partValue',
  ref,
  key,
  within: [value * 0.999, value * 1.001],
});

/** A part whose model (or any setting that is a word) is the one named. */
export const modelIs = (ref: string, model: string): Check => ({
  kind: 'partIs',
  ref,
  key: 'model',
  value: model,
});

export const recorded = (ids: readonly string[]): Check => ({
  kind: 'all',
  checks: ids.map((task) => ({ kind: 'recorded', task }) as const),
});

interface VoltageTask {
  id: string;
  label: string;
  meter: string;
  plus: string;
  minus: string;
  expected: string;
  tolerance: Tolerance;
  requires?: readonly Check[];
  setup: string;
  unit?: TaskUnit;
}

/** A reading of a multimeter on DC volts across two points. */
export const voltageTask = (t: VoltageTask): Task => ({
  id: t.id,
  label: t.label,
  instrument: t.meter,
  measure: { kind: 'voltage', plus: t.plus, minus: t.minus },
  expected: t.expected,
  unit: t.unit ?? 'V',
  tolerance: t.tolerance,
  ...(t.requires !== undefined && { requires: t.requires }),
  setup: t.setup,
});

/** The standard accuracy of a closed form against the bench: a few percent, and a floor for the readings near zero. */
export const within = (relative: number, absolute = 0): Tolerance =>
  absolute > 0 ? { relative, absolute } : { relative };

/** `value` as the text of a hole label: the columns of a part that spans four. */
export const hole = (row: string, column: number): string => `${row}${column}`;

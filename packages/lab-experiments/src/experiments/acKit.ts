import type { Check, SolutionStep, Task, TaskUnit, Tolerance, WaveQuantity } from '../types.ts';

/**
 * The pieces the experiments of the AC laboratory (docs/AC_LAB.md) are made of: how a generator and a scope are set, what a
 * time base has to be for a reading to mean something, and the tasks that read the scope. Nothing here is electrical: it is the
 * vocabulary of the bench the experiments are written in.
 */

export const GEN = 'FG1';
export const SCOPE = 'OSC1';
export const METER = 'DMM1';
export const MAINS = 'AC1';

/** The 1-2-5 positions of the time base knob that are within the band a reading of a signal of frequency `f` needs. */
export function timeBaseBand(f: number): readonly [number, number] {
  // At least two whole periods on the ten divisions (0.25 / f a division), and at least forty samples to a period (2.5 / f).
  return [0.25 / f, 2.5 / f];
}

/** The time base is one the signal can be read on. */
export const timeBase = (f: number): Check => ({
  kind: 'setting',
  instrument: SCOPE,
  key: 'timeDiv',
  within: timeBaseBand(f),
});

/** The generator is set to a frequency, within a half of a percent. */
export const generatorAt = (f: number): Check => ({
  kind: 'setting',
  instrument: GEN,
  key: 'frequency',
  within: [f * 0.995, f * 1.005],
});

export const generatorShape = (shape: string): Check => ({
  kind: 'settingIs',
  instrument: GEN,
  key: 'shape',
  value: shape,
});

export const coupling = (channel: 'ch1' | 'ch2', mode: 'dc' | 'ac'): Check => ({
  kind: 'settingIs',
  instrument: SCOPE,
  key: `${channel}Coupling`,
  value: mode,
});

/** The steps that set a generator, in the order a person turns its knobs. */
export function setGenerator(settings: {
  shape?: string;
  frequency?: number;
  amplitude?: number;
  offset?: number;
}): SolutionStep[] {
  const out: SolutionStep[] = [];
  for (const [key, value] of Object.entries(settings))
    if (value !== undefined) out.push({ do: 'set', ref: GEN, key, value });
  return out;
}

export const setScope = (key: string, value: number | string | boolean): SolutionStep => ({
  do: 'set',
  ref: SCOPE,
  key,
  value,
});

interface WaveTask {
  id: string;
  label: string;
  quantity: WaveQuantity;
  /** The channel and the point of the circuit its probe is on. */
  channel: 'ch1' | 'ch2';
  at: string;
  ground: string;
  expected: string;
  unit: TaskUnit;
  tolerance: Tolerance;
  /** What has to be set first, as checks and in words. */
  requires: readonly Check[];
  setup: string;
}

/** A task that reads one measurement of the scope at a point of the circuit. */
export function waveTask(t: WaveTask): Task {
  return {
    id: t.id,
    label: t.label,
    instrument: SCOPE,
    measure: {
      kind: 'waveform',
      channel: t.channel,
      at: t.at,
      ground: t.ground,
      quantity: t.quantity,
    },
    expected: t.expected,
    unit: t.unit,
    tolerance: t.tolerance,
    requires: t.requires,
    setup: t.setup,
  };
}

interface TransferTask {
  id: string;
  label: string;
  quantity: 'gain' | 'phase';
  input: string;
  output: string;
  ground: string;
  expected: string;
  tolerance: Tolerance;
  requires: readonly Check[];
  setup: string;
}

/** A task that reads the gain or the phase between two points of the circuit: channel 1 on the input and channel 2 on the output. */
export function transferTask(t: TransferTask): Task {
  return {
    id: t.id,
    label: t.label,
    instrument: SCOPE,
    measure: {
      kind: 'transfer',
      input: t.input,
      output: t.output,
      ground: t.ground,
      quantity: t.quantity,
    },
    expected: t.expected,
    unit: t.quantity === 'phase' ? '°' : '',
    ...(t.quantity === 'phase' && { signed: true }),
    tolerance: t.tolerance,
    requires: t.requires,
    setup: t.setup,
  };
}

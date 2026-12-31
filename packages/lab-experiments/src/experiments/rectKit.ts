import { Sketch } from '../sketch.ts';
import type { Check, SolutionStep, Step, Task } from '../types.ts';
import { MAINS, SCOPE, coupling, timeBase, waveTask } from './acKit.ts';

/**
 * What the rectifier experiments share (docs/AC_LAB.md): the mains transformer, the diode drop that the closed forms assume, the
 * expected values that come from them, and the way the scope is set for a DC, an RMS or a ripple reading.
 */

/** The transformer's figures: 230 V to 12 V, a coupling of 0.995, 60 ohm in the primary and 3 ohm in the secondary, 20 H. */
export const TRANSFORMER = {
  turnsRatio: 19.2,
  primaryInductance: 20,
  coupling: 0.995,
  primaryResistance: 60,
  secondaryResistance: 3,
} as const;

/** What a 1N4007 drops at the 5 to 20 mA these circuits carry: the constant drop of the closed forms. */
export const DIODE_DROP = 0.5;

/** The peak of the secondary (a half of it, for the centre-tap transformer): the open-circuit peak, with the winding drops of the small load ignored. */
export const SECONDARY_PEAK = "sqrt(2)*xfmr('open',230,19.2,0.995,60,3,0)";

/** The scope's time base for a signal of 50 or 100 Hz: ten divisions of 10 ms show five cycles of the mains. */
export const MAINS_TIME_BASE = 1e-2;
export const mainsTimeBase = (): Check => timeBase(50);

export const mainsOn: Check = { kind: 'settingIs', instrument: MAINS, key: 'output', value: true };

/** The tasks of the output of a rectifier: its peak, DC, RMS, ripple RMS and frequency, read on channel 2 at `at`. */
export function outputTasks(
  kind: 'half-wave' | 'full-wave' | 'bridge',
  at: string,
  ground: string,
  channel: 'ch1' | 'ch2',
  frequency: number,
  peak: string,
  acTolerance = 0.08,
): Task[] {
  const rect = (key: string): string => `rect('${kind}','${key}',${peak},${DIODE_DROP})`;
  const common = { channel, at, ground } as const;
  const dc = [coupling(channel, 'dc'), mainsTimeBase()];
  const ac = [coupling(channel, 'ac'), mainsTimeBase()];
  return [
    waveTask({
      id: 'out-peak',
      label: 'Peak of the output',
      ...common,
      quantity: 'max',
      expected: rect('peak'),
      unit: 'V',
      tolerance: { relative: 0.04 },
      requires: dc,
      setup: 'Set the time base to 10 ms a division and the channel to DC coupling.',
    }),
    waveTask({
      id: 'out-dc',
      label: 'DC value of the output (the mean)',
      ...common,
      quantity: 'mean',
      expected: rect('dc'),
      unit: 'V',
      tolerance: { relative: 0.05 },
      requires: dc,
      setup: 'Set the time base to 10 ms a division and the channel to DC coupling.',
    }),
    waveTask({
      id: 'out-rms',
      label: 'RMS value of the whole output',
      ...common,
      quantity: 'rms',
      expected: rect('rms'),
      unit: 'V',
      tolerance: { relative: 0.05 },
      requires: dc,
      setup: 'Set the time base to 10 ms a division and the channel to DC coupling.',
    }),
    waveTask({
      id: 'out-frequency',
      label: 'Frequency of the output',
      ...common,
      quantity: 'frequency',
      expected: String(frequency),
      unit: 'Hz',
      tolerance: { relative: 0.01 },
      requires: dc,
      setup: 'Set the time base to 10 ms a division.',
    }),
    waveTask({
      id: 'out-ac',
      label: 'RMS value of the AC part of the output (the ripple)',
      ...common,
      quantity: 'rms',
      expected: rect('acrms'),
      unit: 'V',
      tolerance: { relative: acTolerance },
      requires: ac,
      setup: 'Set the channel to AC coupling, so that the DC part is taken out.',
    }),
  ];
}

/** The step that takes the readings of the output, then of the AC part after changing the coupling. */
export const readOutputSteps = (channel: 'ch1' | 'ch2'): Step[] => [
  {
    id: 'read-dc',
    text: 'With the channel DC coupled and the time base at 10 ms a division, read the peak, the DC value, the RMS value and the frequency of the output.',
    why: 'A DC coupled scope shows the whole signal. Its mean is the DC voltage that a DC voltmeter would read, and its RMS is of the whole signal: the power it delivers to a load.',
    done: {
      kind: 'all',
      checks: ['out-peak', 'out-dc', 'out-rms', 'out-frequency'].map(
        (task) => ({ kind: 'recorded', task }) as const,
      ),
    },
  },
  {
    id: 'read-ac',
    text: `Switch channel ${channel === 'ch1' ? 1 : 2} to AC coupling, and read the RMS value of what is left: the ripple.`,
    why: 'AC coupling takes the DC part out, so that what is read is the AC part alone. The ratio of that to the DC part is the ripple factor: how far the output is from a steady voltage.',
    done: { kind: 'recorded', task: 'out-ac' },
  },
];

/** The scope steps of a solution that sets the time base and the coupling, then reads the output tasks. */
export const readOutputSolution = (channel: 'ch1' | 'ch2'): SolutionStep[] => [
  { do: 'set', ref: SCOPE, key: `${channel}Coupling`, value: 'dc' },
  { do: 'record', task: 'out-peak' },
  { do: 'record', task: 'out-dc' },
  { do: 'record', task: 'out-rms' },
  { do: 'record', task: 'out-frequency' },
  { do: 'set', ref: SCOPE, key: `${channel}Coupling`, value: 'ac' },
  { do: 'record', task: 'out-ac' },
];

/** The sketch of the source, the transformer and the ground, which the rectifier diagrams all begin with. */
export function transformerSketch(id: string, title: string): Sketch {
  const s = new Sketch(id, title);
  s.part('v1', 'ac_voltage', { x: 100, y: 200 }, { amplitude: 325, frequency: 50 }, 90);
  return s;
}

/** The names of the terminals of the transformer, as the diagram has them and the bench: K1.A1 is T1.P1. */
export const TRANSFORMER_NAMES: Readonly<Record<string, string>> = {
  'K1.A1': 'T1.P1',
  'K1.B1': 'T1.P2',
  'K1.A2': 'T1.S1',
  'K1.B2': 'T1.S2',
};

/** The part of a start that puts the transformer on the table with its figures. */
export const transformerStart: SolutionStep = {
  do: 'part',
  type: 'transformer',
  ref: 'T1',
  x: -330,
  y: 140,
  set: { ...TRANSFORMER },
};

/** The steps that join the mains to the primary of the transformer. */
export const mainsLeads: SolutionStep[] = [
  { do: 'lead', from: `${MAINS}.L`, to: 'T1.P1' },
  { do: 'lead', from: `${MAINS}.N`, to: 'T1.P2' },
];

export const mainsStart: SolutionStep = { do: 'instrument', type: 'mains', ref: MAINS };

export const mainsStep: Step = {
  id: 'mains',
  text: 'Join the live (L) and neutral (N) sockets of the mains supply to the primary of the transformer, T1.P1 and T1.P2, and switch the supply on.',
  why: 'The transformer takes the supply down from 230 V to 12 V, and keeps the circuit after it apart from the mains: it is isolated, so the scope can be joined to it anywhere.',
  hint: 'In the Connections tab add leads from AC1.L to T1.P1 and from AC1.N to T1.P2, then switch the output of the supply on.',
  done: {
    kind: 'all',
    checks: [
      { kind: 'joined', a: 'AC1.L', b: 'T1.P1' },
      { kind: 'joined', a: 'AC1.N', b: 'T1.P2' },
      mainsOn,
    ],
  },
};

import { Sketch } from '../sketch.ts';
import type { Experiment, Step, Task } from '../types.ts';
import {
  GEN,
  SCOPE,
  generatorAt,
  setGenerator,
  setScope,
  timeBase,
  transferTask,
} from './acKit.ts';

const R = 1000;
const L = 0.1;
/** A fifth of the cut-off, the cut-off and three times it. The cut-off is R / (2 pi L) = 1.59 kHz. */
const FREQUENCIES = [300, 1600, 5000] as const;
/** The time base for each: forty samples to a period or more, and two periods at least. */
const TIME_BASE = { 300: 2e-3, 1600: 1e-3, 5000: 2e-4 } as const;

const diagram = (() => {
  const s = new Sketch('rl', 'RL circuit');
  s.part('v1', 'ac_voltage', { x: 100, y: 200 }, { amplitude: 2, frequency: 1000 }, 90);
  s.part('r1', 'resistor', { x: 240, y: 120 }, { resistance: R }, 0);
  s.part('l1', 'inductor', { x: 380, y: 200 }, { inductance: L }, 90);
  s.part('g1', 'ground', { x: 100, y: 320 });
  s.part('g2', 'ground', { x: 380, y: 320 });
  s.wire(s.t('v1', 'P'), s.t('r1', 'A'), [{ x: 100, y: 120 }]);
  s.wire(s.t('r1', 'B'), s.t('l1', 'A'), [{ x: 380, y: 120 }]);
  s.wire(s.t('l1', 'B'), s.t('g2', 'G'));
  s.wire(s.t('v1', 'N'), s.t('g1', 'G'));
  return s.doc;
})();

const where = { input: 'R1.A', output: 'L1.A', ground: 'L1.B' } as const;

const tasks: Task[] = FREQUENCIES.flatMap((f) => {
  const requires = [generatorAt(f), timeBase(f)];
  const setup = `Set the generator to ${f} Hz and the time base to ${TIME_BASE[f] * 1000} ms a division.`;
  return [
    transferTask({
      id: `gain-${f}`,
      label: `Gain across the inductor at ${f} Hz`,
      quantity: 'gain',
      ...where,
      expected: `rlhigh('gain',${R},${L},${f})`,
      tolerance: { relative: 0.03 },
      requires,
      setup,
    }),
    transferTask({
      id: `phase-${f}`,
      label: `Phase across the inductor at ${f} Hz`,
      quantity: 'phase',
      ...where,
      expected: `rlhigh('phase',${R},${L},${f})`,
      tolerance: { absolute: 2 },
      requires,
      setup,
    }),
  ];
});

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push R1 and L1 into the breadboard: R1 from column 1 to column 5, and L1 from column 5 to column 9.',
    why: 'The resistor and the inductor are in series, and the output is taken across the inductor.',
    hint: 'Type e1 for R1 and d5 for L1 in their hole fields.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'partPlaced', ref: 'R1', on: 'board' },
        { kind: 'partPlaced', ref: 'L1', on: 'board' },
      ],
    },
  },
  {
    id: 'generator',
    text: 'Join the OUT socket of the generator to the free end of R1 (column 1), and switch its output on.',
    why: 'The generator is the source of the circuit. Its return is the chassis.',
    hint: 'A lead from FG1.OUT to a1.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'FG1.OUT', b: 'R1.A' },
        { kind: 'settingIs', instrument: GEN, key: 'output', value: true },
      ],
    },
  },
  {
    id: 'clips',
    text: 'Put both clips of the scope on the free end of L1, in column 9.',
    why: 'Both channels measure from the chassis, which has to be where the inductor meets the generator’s return.',
    hint: 'Leads from OSC1.CH1G to a9 and from OSC1.CH2G to b9.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'OSC1.CH1G', b: 'L1.B' },
        { kind: 'joined', a: 'OSC1.CH2G', b: 'L1.B' },
      ],
    },
  },
  {
    id: 'probes',
    text: 'Put the probe of channel 1 on the input (the free end of R1) and the probe of channel 2 on the junction of R1 and L1, and switch channel 2 on.',
    why: 'Channel 1 shows what goes into the circuit and channel 2 the voltage across the inductor.',
    hint: 'Leads from OSC1.CH1 to b1 and OSC1.CH2 to b5.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'OSC1.CH1', b: 'R1.A' },
        { kind: 'joined', a: 'OSC1.CH2', b: 'L1.A' },
        { kind: 'settingIs', instrument: SCOPE, key: 'ch2On', value: true },
      ],
    },
  },
  {
    id: 'sine',
    text: 'Set the generator to a sine wave of 2 V.',
    why: 'The circuit is linear, so the size of the input changes nothing about the gain. Only a sine wave comes out as a sine wave.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'settingIs', instrument: GEN, key: 'shape', value: 'sine' },
        { kind: 'setting', instrument: GEN, key: 'amplitude', within: [1.99, 2.01] },
      ],
    },
  },
  ...FREQUENCIES.map((f): Step => ({
    id: `at-${f}`,
    text: `Set the generator to ${f} Hz and the time base to ${TIME_BASE[f] * 1000} ms a division, and read the gain and the phase.`,
    why:
      f === 1600
        ? 'Near the cut-off frequency the output is 0.71 of the input and 45 degrees ahead of it.'
        : f === 300
          ? 'Well below the cut-off frequency the inductor passes little: its reactance is small against the resistor.'
          : 'Well above the cut-off frequency the inductor passes nearly all the signal, and the output is nearly in phase with the input.',
    done: {
      kind: 'all',
      checks: [`gain-${f}`, `phase-${f}`].map((task) => ({ kind: 'recorded', task }) as const),
    },
  })),
];

export const rlCircuit: Experiment = {
  slug: 'rl-circuit',
  title: 'RL circuit behaviour',
  group: 'ac',
  level: 2,
  minutes: 40,
  objective:
    'Measure the gain and the phase of the voltage across the inductor of a series RL circuit at three frequencies with an oscilloscope, and show that they follow ωL/√(R²+ω²L²) and 90° − arctan(ωL/R).',
  theory: [
    {
      kind: 'p',
      text: 'The impedance of an inductor is Z_L = jωL: its size, the reactance X_L = ωL, rises with the frequency, and the voltage across it is a quarter of a cycle ahead of the current through it. In series with a resistor it divides the voltage, and taken across the inductor the circuit passes high frequencies and blocks low ones: it is a high-pass filter.',
    },
    {
      kind: 'math',
      latex:
        '\\dfrac{V_L}{V_{in}} = \\dfrac{j\\omega L}{R + j\\omega L}, \\quad \\left|\\dfrac{V_L}{V_{in}}\\right| = \\dfrac{\\omega L}{\\sqrt{R^2 + (\\omega L)^2}}, \\quad \\varphi = 90^\\circ - \\arctan\\dfrac{\\omega L}{R}',
    },
    {
      kind: 'p',
      text: 'At the cut-off frequency f_c = R/(2πL) the reactance equals the resistance: the gain is 0.707 and the output is 45° ahead of the input. For 1 kΩ and 100 mH, f_c = 1.59 kHz. The input is taken after the generator’s 50 Ω, at the free end of R₁. The inductor of the bench is ideal: it has no winding resistance, which a real one has.',
    },
  ],
  requires: {
    parts: ['Resistor 1 kΩ', 'Inductor 100 mH'],
    instruments: ['Function generator', 'Oscilloscope'],
  },
  diagram,
  reference: 'topology',
  bench: { V1: GEN },
  start: [
    { do: 'instrument', type: 'fgen', ref: GEN },
    { do: 'instrument', type: 'scope', ref: SCOPE },
    { do: 'part', type: 'resistor', ref: 'R1', x: -300, y: 130, set: { resistance: R } },
    { do: 'part', type: 'inductor', ref: 'L1', x: -250, y: 130, set: { inductance: L } },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'Frequency response of the RL circuit',
      columns: [
        { id: 'gain', label: 'Gain' },
        { id: 'gainExpected', label: 'Gain expected' },
        { id: 'db', label: 'Gain', unit: 'dB' },
        { id: 'phase', label: 'Phase', unit: '°' },
        { id: 'phaseExpected', label: 'Phase expected', unit: '°' },
      ],
      rows: FREQUENCIES.map((f) => ({
        label: `${f} Hz`,
        cells: {
          gain: { kind: 'task', task: `gain-${f}` },
          gainExpected: { kind: 'expected', task: `gain-${f}` },
          db: { kind: 'formula', formula: '20 * ln(gain) / ln(10)', unit: '', digits: 3 },
          phase: { kind: 'task', task: `phase-${f}` },
          phaseExpected: { kind: 'expected', task: `phase-${f}` },
        },
      })),
    },
    {
      title: 'The cut-off frequency and the time constant',
      columns: [
        { id: 'r', label: 'R', unit: 'Ω' },
        { id: 'l', label: 'L', unit: 'H' },
        { id: 'fc', label: 'f = R / (2π L)', unit: 'Hz' },
        { id: 'tau', label: 'L / R', unit: 's' },
      ],
      rows: [
        {
          label: 'From the values',
          cells: {
            r: { kind: 'formula', formula: "part('R1','resistance')", unit: 'Ω' },
            l: { kind: 'formula', formula: "part('L1','inductance')", unit: 'H' },
            fc: { kind: 'formula', formula: 'r / (2 * 3.14159265 * l)', unit: 'Hz' },
            tau: { kind: 'formula', formula: 'l / r', unit: 's' },
          },
        },
        {
          label: 'From the gain read at 300 Hz',
          cells: {
            fc: {
              kind: 'formula',
              formula: "300 * sqrt(1 / t('gain-300') ^ 2 - 1)",
              unit: 'Hz',
            },
          },
        },
      ],
    },
  ],
  expectedObservations: [
    'At 300 Hz the output is small (gain 0.19) and 79° ahead of the input.',
    'At 1.6 kHz, at the cut-off frequency of 1.59 kHz, the gain is 0.71 and the output is 45° ahead.',
    'At 5 kHz the gain is 0.95 and the output is 18° ahead of the input: it is nearly the input.',
    'The phase lead falls from 90° towards 0° as the frequency rises, and the gain rises from 0 towards 1: the opposite of the RC circuit.',
  ],
  equations: [
    { label: 'Reactance of the inductor', latex: 'X_L = 2\\pi f L' },
    { label: 'Gain', latex: '|H| = \\dfrac{2\\pi f L}{\\sqrt{R^2 + (2\\pi f L)^2}}' },
    { label: 'Phase of the output', latex: '\\varphi = 90^\\circ - \\arctan\\dfrac{2\\pi f L}{R}' },
    { label: 'Cut-off frequency', latex: 'f_c = \\dfrac{R}{2\\pi L}' },
    { label: 'Time constant', latex: '\\tau = L / R' },
  ],
  analysis: [
    {
      kind: 'p',
      text: 'In the first table compare each measured gain and phase with the expected one. The cut-off frequency in the second table is where the gain should be 0.707: the 1.6 kHz reading is just above it. Then compare with the RC circuit: there the output was taken across the capacitor and lagged, here it is taken across the inductor and leads; the two outputs at one frequency add, as vectors, to the input.',
    },
    {
      kind: 'p',
      text: 'The gain and the phase do not depend on the amplitude of the generator. The small differences from the expected values are the sampling of the screen and the 1 MΩ and 15 pF of the scope probe.',
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'Why does the voltage across the inductor lead the voltage across the resistor, which is in phase with the current?',
      answer:
        'The voltage across an inductor is proportional to the rate of change of the current, so it is greatest when the current is rising fastest, a quarter of a cycle before the current is at its peak.',
    },
    {
      id: 'q2',
      text: 'What would happen to the cut-off frequency if R1 were 2 kΩ, and why?',
      answer:
        'It would double, to 3.18 kHz. The reactance has to be twice as large to equal the resistance.',
    },
    {
      id: 'q3',
      text: 'What is the voltage across R1 when the gain across L1 is 0.707, if the input is 2 V?',
      answer:
        'The same, 0.707 of the input: the two voltages are at right angles, and 0.707² + 0.707² = 1.',
    },
    {
      id: 'q4',
      text: 'What does a real inductor have that this one does not, and how would it change the result at 300 Hz?',
      answer:
        'It has winding resistance in series. At 300 Hz, where the inductor’s reactance is only 190 Ω, a winding resistance of 100 Ω would add to the gain and cut the phase lead.',
    },
  ],
  solution: [
    { do: 'seat', ref: 'R1', at: 'e1' },
    { do: 'seat', ref: 'L1', at: 'd5' },
    { do: 'lead', from: `${GEN}.OUT`, to: 'a1' },
    { do: 'set', ref: GEN, key: 'output', value: true },
    { do: 'lead', from: `${SCOPE}.CH1G`, to: 'a9' },
    { do: 'lead', from: `${SCOPE}.CH2G`, to: 'b9' },
    { do: 'lead', from: `${SCOPE}.CH1`, to: 'b1' },
    { do: 'lead', from: `${SCOPE}.CH2`, to: 'b5' },
    setScope('ch2On', true),
    ...setGenerator({ shape: 'sine', amplitude: 2 }),
    ...FREQUENCIES.flatMap((f) => [
      ...setGenerator({ frequency: f }),
      setScope('timeDiv', TIME_BASE[f]),
      { do: 'record', task: `gain-${f}` } as const,
      { do: 'record', task: `phase-${f}` } as const,
    ]),
  ],
};

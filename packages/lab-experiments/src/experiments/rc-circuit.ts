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
const C = 1e-7;
/** The three frequencies: a third of the cut-off, the cut-off and three times it. The cut-off is 1.59 kHz. */
const FREQUENCIES = [500, 1500, 5000] as const;
/** The time base for each: forty samples to a period or more, and two periods at least. */
const TIME_BASE = { 500: 1e-3, 1500: 5e-4, 5000: 2e-4 } as const;

const diagram = (() => {
  const s = new Sketch('rc', 'RC circuit');
  s.part('v1', 'ac_voltage', { x: 100, y: 200 }, { amplitude: 2, frequency: 1000 }, 90);
  s.part('r1', 'resistor', { x: 240, y: 120 }, { resistance: R }, 0);
  s.part('c1', 'capacitor', { x: 380, y: 200 }, { capacitance: C }, 90);
  s.part('g1', 'ground', { x: 100, y: 320 });
  s.part('g2', 'ground', { x: 380, y: 320 });
  s.wire(s.t('v1', 'P'), s.t('r1', 'A'), [{ x: 100, y: 120 }]);
  s.wire(s.t('r1', 'B'), s.t('c1', 'A'), [{ x: 380, y: 120 }]);
  s.wire(s.t('c1', 'B'), s.t('g2', 'G'));
  s.wire(s.t('v1', 'N'), s.t('g1', 'G'));
  return s.doc;
})();

const where = { input: 'R1.A', output: 'C1.A', ground: 'C1.B' } as const;

const tasks: Task[] = FREQUENCIES.flatMap((f) => {
  const requires = [generatorAt(f), timeBase(f)];
  const setup = `Set the generator to ${f} Hz and the time base to ${TIME_BASE[f] * 1000} ms a division.`;
  return [
    transferTask({
      id: `gain-${f}`,
      label: `Gain of the circuit at ${f} Hz`,
      quantity: 'gain',
      ...where,
      expected: `rclow('gain',${R},${C},${f})`,
      tolerance: { relative: 0.03 },
      requires,
      setup,
    }),
    transferTask({
      id: `phase-${f}`,
      label: `Phase of the output at ${f} Hz`,
      quantity: 'phase',
      ...where,
      expected: `rclow('phase',${R},${C},${f})`,
      tolerance: { absolute: 2 },
      requires,
      setup,
    }),
  ];
});

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push R1 and C1 into the breadboard: R1 from column 1 to column 5, and C1 in columns 5 and 6.',
    why: 'The resistor and the capacitor are in series: the capacitor is where the output is taken.',
    hint: 'Type e1 for R1 and d5 for C1 in their hole fields.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'partPlaced', ref: 'R1', on: 'board' },
        { kind: 'partPlaced', ref: 'C1', on: 'board' },
      ],
    },
  },
  {
    id: 'generator',
    text: 'Join the OUT socket of the generator to the free end of R1 (column 1), and switch its output on.',
    why: 'The generator is the source of the circuit. Its return is the chassis, so nothing else has to be joined to it.',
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
    text: 'Put both clips of the scope on the bottom of C1, in column 6.',
    why: 'Both channels measure from the chassis. The clips must be on the point the circuit is measured from, which is where the capacitor meets the generator’s return.',
    hint: 'Leads from OSC1.CH1G to a6 and from OSC1.CH2G to b6.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'OSC1.CH1G', b: 'C1.B' },
        { kind: 'joined', a: 'OSC1.CH2G', b: 'C1.B' },
      ],
    },
  },
  {
    id: 'probes',
    text: 'Put the probe of channel 1 on the input (the free end of R1) and the probe of channel 2 on the output (the junction of R1 and C1), and switch channel 2 on.',
    why: 'Channel 1 shows what goes into the circuit and channel 2 what comes out. Their sizes give the gain, and how far apart they are in time gives the phase.',
    hint: 'Leads from OSC1.CH1 to b1 and OSC1.CH2 to b5. Channel 2 is switched on in the properties of the scope.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'OSC1.CH1', b: 'R1.A' },
        { kind: 'joined', a: 'OSC1.CH2', b: 'C1.A' },
        { kind: 'settingIs', instrument: SCOPE, key: 'ch2On', value: true },
      ],
    },
  },
  {
    id: 'sine',
    text: 'Set the generator to a sine wave of 2 V.',
    why: 'The circuit is linear, so the size of the input changes nothing about the gain. The shape matters: only a sine wave comes out as a sine wave.',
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
      f === 1500
        ? 'Near the cut-off frequency the output is 0.71 of the input and 45 degrees behind it.'
        : f === 500
          ? 'Well below the cut-off frequency the capacitor passes the signal almost as it is.'
          : 'Well above the cut-off frequency the capacitor shorts the signal, and the output is small and nearly a quarter of a cycle behind.',
    done: {
      kind: 'all',
      checks: [`gain-${f}`, `phase-${f}`].map((task) => ({ kind: 'recorded', task }) as const),
    },
  })),
];

export const rcCircuit: Experiment = {
  slug: 'rc-circuit',
  title: 'RC circuit behaviour',
  group: 'ac',
  level: 2,
  minutes: 40,
  objective:
    'Measure the gain and the phase shift of a series RC circuit at three frequencies with an oscilloscope, and show that they follow 1/√(1+(ωRC)²) and −arctan(ωRC).',
  theory: [
    {
      kind: 'p',
      text: 'A resistor and a capacitor in series divide an AC voltage by their impedances. The impedance of the capacitor is Z_C = 1/(jωC), and its size, the reactance X_C = 1/(ωC), falls as the frequency rises. Taken across the capacitor, the circuit passes low frequencies and blocks high ones: it is a low-pass filter.',
    },
    {
      kind: 'math',
      latex:
        '\\dfrac{V_{out}}{V_{in}} = \\dfrac{1}{1 + j\\omega R C}, \\quad \\left|\\dfrac{V_{out}}{V_{in}}\\right| = \\dfrac{1}{\\sqrt{1 + (\\omega R C)^2}}, \\quad \\varphi = -\\arctan(\\omega R C)',
    },
    {
      kind: 'p',
      text: 'At the cut-off frequency f_c = 1/(2πRC) the reactance equals the resistance: the gain is 1/√2 = 0.707 and the output is 45° behind the input. For 1 kΩ and 100 nF, f_c = 1.59 kHz. The input is taken after the generator’s 50 Ω, at the free end of R₁, so that the 50 Ω is not part of the divider that is measured.',
    },
  ],
  requires: {
    parts: ['Resistor 1 kΩ', 'Capacitor 100 nF'],
    instruments: ['Function generator', 'Oscilloscope'],
  },
  diagram,
  reference: 'topology',
  bench: { V1: GEN },
  start: [
    { do: 'instrument', type: 'fgen', ref: GEN },
    { do: 'instrument', type: 'scope', ref: SCOPE },
    { do: 'part', type: 'resistor', ref: 'R1', x: -300, y: 130, set: { resistance: R } },
    { do: 'part', type: 'capacitor', ref: 'C1', x: -250, y: 130, set: { capacitance: C } },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'Frequency response of the RC circuit',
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
      title: 'The cut-off frequency',
      columns: [
        { id: 'r', label: 'R', unit: 'Ω' },
        { id: 'c', label: 'C', unit: 'F' },
        { id: 'fc', label: 'f = 1 / (2π R C)', unit: 'Hz' },
        { id: 'tau', label: 'R C', unit: 's' },
      ],
      rows: [
        {
          label: 'From the values',
          cells: {
            r: { kind: 'formula', formula: "part('R1','resistance')", unit: 'Ω' },
            c: { kind: 'formula', formula: "part('C1','capacitance')", unit: 'F' },
            fc: { kind: 'formula', formula: '1 / (2 * 3.14159265 * r * c)', unit: 'Hz' },
            tau: { kind: 'formula', formula: 'r * c', unit: 's' },
          },
        },
        {
          label: 'From the gain read at 5 kHz',
          cells: {
            fc: {
              kind: 'formula',
              formula: "5000 / sqrt(1 / t('gain-5000') ^ 2 - 1)",
              unit: 'Hz',
            },
          },
        },
      ],
    },
  ],
  expectedObservations: [
    'At 500 Hz the output is nearly as large as the input (gain 0.95) and 17° behind it.',
    'At 1.5 kHz, close to the cut-off frequency of 1.59 kHz, the gain is 0.73 and the output is 46° behind.',
    'At 5 kHz the gain has fallen to 0.30 and the output is 72° behind: nearly a quarter of a cycle.',
    'The phase lag grows from 0° towards 90° as the frequency rises, and the gain falls from 1 towards 0, in dB by about 20 dB for each tenfold rise well above the cut-off.',
  ],
  equations: [
    { label: 'Reactance of the capacitor', latex: 'X_C = \\dfrac{1}{2\\pi f C}' },
    { label: 'Gain', latex: '|H| = \\dfrac{1}{\\sqrt{1 + (2\\pi f R C)^2}}' },
    { label: 'Phase of the output', latex: '\\varphi = -\\arctan(2\\pi f R C)' },
    { label: 'Cut-off frequency', latex: 'f_c = \\dfrac{1}{2\\pi R C}' },
    { label: 'Gain in decibels', latex: 'G = 20 \\log_{10}|H|' },
  ],
  analysis: [
    {
      kind: 'p',
      text: 'In the first table compare each measured gain and phase with the expected one. Then find the cut-off frequency from the second table, and see that the gain at 1.5 kHz, which is just under it, is a little over 0.707 and the phase a little under 45°. Plot the gain in dB against the frequency on a logarithmic axis: above the cut-off it falls by about 20 dB for each tenfold rise in the frequency.',
    },
    {
      kind: 'p',
      text: 'The expected values do not depend on the amplitude, so repeat one reading with 1 V instead of 2 V and see that the gain and the phase do not change: the circuit is linear. The small differences that remain are the 1 MΩ and 15 pF of the scope probe on the output, and the sampling of the screen.',
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'At what frequency does the output of this circuit fall to 0.707 of the input, and what is the phase there?',
      answer:
        'At the cut-off frequency 1 / (2πRC) = 1.59 kHz, with the output 45° behind the input.',
    },
    {
      id: 'q2',
      text: 'If C1 were 200 nF instead of 100 nF, would the cut-off frequency go up or down, and by how much?',
      answer:
        'Down, to half of 1.59 kHz: 796 Hz. The cut-off is inversely proportional to the capacitance.',
    },
    {
      id: 'q3',
      text: 'Why is the output behind the input and not ahead of it?',
      answer:
        'The current is limited by the resistor and leads the voltage across the capacitor by 90°. The voltage across the capacitor builds up after the current has flowed, so it lags.',
    },
    {
      id: 'q4',
      text: 'What would the circuit do to a 50 Hz hum and to a 50 kHz signal in the same input?',
      answer:
        'It would pass the 50 Hz nearly unchanged (gain 0.999) and reduce the 50 kHz to 0.03 of its size: a low-pass filter.',
    },
  ],
  solution: [
    { do: 'seat', ref: 'R1', at: 'e1' },
    { do: 'seat', ref: 'C1', at: 'd5' },
    { do: 'lead', from: `${GEN}.OUT`, to: 'a1' },
    { do: 'set', ref: GEN, key: 'output', value: true },
    { do: 'lead', from: `${SCOPE}.CH1G`, to: 'a6' },
    { do: 'lead', from: `${SCOPE}.CH2G`, to: 'b6' },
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

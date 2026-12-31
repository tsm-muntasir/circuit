import { Sketch } from '../sketch.ts';
import type { Check, Experiment, Step, Task } from '../types.ts';
import {
  GEN,
  SCOPE,
  generatorAt,
  setGenerator,
  setScope,
  timeBase,
  transferTask,
  waveTask,
} from './acKit.ts';

const R = 47;
const L = 0.01;
const C = 1e-7;
const F0 = `rlc('f0',${R},${L},${C})`;
/** Half the resonant frequency, the resonant frequency and twice it. The values are f0 = 5032.9 Hz. */
const LOW = 2516;
const HIGH = 10066;
const RES = 5033;
const TIME_BASE = { [LOW]: 5e-4, [RES]: 2e-4, [HIGH]: 1e-4 } as const;

const diagram = (() => {
  const s = new Sketch('rlc', 'Series resonance');
  s.part('v1', 'ac_voltage', { x: 100, y: 200 }, { amplitude: 2, frequency: 1000 }, 90);
  s.part('r1', 'resistor', { x: 220, y: 120 }, { resistance: R }, 0);
  s.part('l1', 'inductor', { x: 360, y: 120 }, { inductance: L }, 0);
  s.part('c1', 'capacitor', { x: 480, y: 200 }, { capacitance: C }, 90);
  s.part('g1', 'ground', { x: 100, y: 320 });
  s.part('g2', 'ground', { x: 480, y: 320 });
  s.wire(s.t('v1', 'P'), s.t('r1', 'A'), [{ x: 100, y: 120 }]);
  s.wire(s.t('r1', 'B'), s.t('l1', 'A'));
  s.wire(s.t('l1', 'B'), s.t('c1', 'A'), [{ x: 480, y: 120 }]);
  s.wire(s.t('c1', 'B'), s.t('g2', 'G'));
  s.wire(s.t('v1', 'N'), s.t('g1', 'G'));
  return s.doc;
})();

const where = { input: 'R1.A', output: 'C1.A', ground: 'C1.B' } as const;

/** At resonance the voltage across the capacitor is a quarter of a cycle behind the source: it is tuned until the scope says -90 degrees. */
const tuned: Check = {
  kind: 'scope',
  instrument: SCOPE,
  quantity: 'phase',
  within: [-93, -87],
};

const resonanceRequires = [tuned, timeBase(RES)];
const setup = (f: number): string =>
  `Set the generator to ${f} Hz and the time base to ${TIME_BASE[f as keyof typeof TIME_BASE]! * 1000} ms a division.`;

const tasks: Task[] = [
  waveTask({
    id: 'f-res',
    label: 'The resonant frequency found by tuning',
    channel: 'ch1',
    at: 'R1.A',
    ground: 'C1.B',
    quantity: 'frequency',
    expected: F0,
    unit: 'Hz',
    tolerance: { relative: 0.02 },
    requires: resonanceRequires,
    setup:
      'Tune the generator until the phase of channel 2 against channel 1 reads -90°, with the time base at 0.2 ms a division, then read the frequency.',
  }),
  transferTask({
    id: 'gain-res',
    label: 'Gain across the capacitor at resonance',
    quantity: 'gain',
    ...where,
    expected: `rlcc('gain',${R},${L},${C},${F0})`,
    tolerance: { relative: 0.05 },
    requires: resonanceRequires,
    setup: 'Tune the generator until the phase of channel 2 against channel 1 reads -90°.',
  }),
  ...[LOW, HIGH].flatMap((f) => {
    const requires = [generatorAt(f), timeBase(f)];
    const word = f === LOW ? 'half' : 'twice';
    return [
      transferTask({
        id: `gain-${f}`,
        label: `Gain across the capacitor at ${word} the resonant frequency`,
        quantity: 'gain',
        ...where,
        expected: `rlcc('gain',${R},${L},${C},${f})`,
        tolerance: { relative: 0.04 },
        requires,
        setup: setup(f),
      }),
      transferTask({
        id: `phase-${f}`,
        label: `Phase across the capacitor at ${word} the resonant frequency`,
        quantity: 'phase',
        ...where,
        expected: `rlcc('phase',${R},${L},${C},${f})`,
        tolerance: { absolute: 3 },
        requires,
        setup: setup(f),
      }),
    ];
  }),
];

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push R1, L1 and C1 into the breadboard in a row: R1 from column 1 to 5, L1 from 5 to 9, and C1 in columns 9 and 10.',
    why: 'The three are in series. The capacitor is last so that its voltage, which is the output, is measured from the chassis.',
    hint: 'Type e1 for R1, d5 for L1 and c9 for C1.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'partPlaced', ref: 'R1', on: 'board' },
        { kind: 'partPlaced', ref: 'L1', on: 'board' },
        { kind: 'partPlaced', ref: 'C1', on: 'board' },
      ],
    },
  },
  {
    id: 'generator',
    text: 'Join the OUT socket of the generator to the free end of R1 (column 1), and switch its output on.',
    why: 'The generator drives the whole series circuit. Its return is the chassis.',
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
    text: 'Put both clips of the scope on the free end of C1, in column 10.',
    why: 'The clips go on the chassis, which is where the capacitor returns to the generator.',
    hint: 'Leads from OSC1.CH1G to a10 and from OSC1.CH2G to b10.',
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
    text: 'Put the probe of channel 1 on the input (the free end of R1) and the probe of channel 2 on the junction of L1 and C1, and switch channel 2 on.',
    why: 'Channel 2 is the voltage across the capacitor. At resonance it is Q times the voltage that channel 1 shows.',
    hint: 'Leads from OSC1.CH1 to b1 and OSC1.CH2 to b9.',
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
    why: 'Resonance is a property of a sine wave of one frequency. A square wave would excite it with its harmonics as well.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'settingIs', instrument: GEN, key: 'shape', value: 'sine' },
        { kind: 'setting', instrument: GEN, key: 'amplitude', within: [1.99, 2.01] },
      ],
    },
  },
  {
    id: 'tune',
    text: 'Set the time base to 0.2 ms a division. Raise the frequency of the generator from 3 kHz until the phase of channel 2 against channel 1 reads -90°. Read the frequency, and the gain there.',
    why: 'The current in a series RLC is in phase with the source only at resonance, where the reactances cancel. The voltage across the capacitor is then a quarter of a cycle behind it, because it is the integral of that current.',
    hint: 'The phase is in the readout of the oscilloscope. It is -90° within a few percent of 5 kHz.',
    done: {
      kind: 'all',
      checks: ['f-res', 'gain-res'].map((task) => ({ kind: 'recorded', task }) as const),
    },
  },
  {
    id: 'low',
    text: 'Set the generator to half the resonant frequency, 2516 Hz, and the time base to 0.5 ms a division, and read the gain and the phase.',
    why: 'Below resonance the capacitor’s reactance is the larger one: the circuit is capacitive, and the output is nearly the source.',
    done: {
      kind: 'all',
      checks: [`gain-${LOW}`, `phase-${LOW}`].map((task) => ({ kind: 'recorded', task }) as const),
    },
  },
  {
    id: 'high',
    text: 'Set the generator to twice the resonant frequency, 10066 Hz, and the time base to 0.1 ms a division, and read the gain and the phase.',
    why: 'Above resonance the inductor’s reactance is the larger one: the circuit is inductive, and the capacitor sees little and is nearly in antiphase with the source.',
    done: {
      kind: 'all',
      checks: [`gain-${HIGH}`, `phase-${HIGH}`].map(
        (task) => ({ kind: 'recorded', task }) as const,
      ),
    },
  },
];

export const rlcResonance: Experiment = {
  slug: 'rlc-resonance',
  title: 'RLC resonance',
  group: 'ac',
  level: 3,
  minutes: 50,
  objective:
    'Find the resonant frequency of a series RLC circuit by tuning for a phase of -90° across the capacitor, measure the voltage magnification Q there, and read the gain and phase half and twice that frequency.',
  theory: [
    {
      kind: 'p',
      text: 'In a series circuit of R, L and C the reactance of the inductor, ωL, rises with the frequency and that of the capacitor, 1/(ωC), falls. They are of opposite sign, so at one frequency they cancel. The impedance is then the resistance alone, the current is the greatest it gets and it is in phase with the source: this is series resonance.',
    },
    {
      kind: 'math',
      latex:
        'f_0 = \\dfrac{1}{2\\pi\\sqrt{LC}}, \\quad Q = \\dfrac{1}{R}\\sqrt{\\dfrac{L}{C}} = \\dfrac{\\omega_0 L}{R}, \\quad BW = \\dfrac{f_0}{Q}',
    },
    {
      kind: 'p',
      text: 'At resonance the voltage across the capacitor, and the voltage across the inductor, is Q times the source’s, and the capacitor’s is a quarter of a cycle behind. For R₁ = 47 Ω, L₁ = 10 mH and C₁ = 100 nF, f₀ = 5.03 kHz and Q = 6.7. Channel 1 is on the output of the generator, after its own 50 Ω, so the Q that is measured is that of R₁ alone.',
    },
    {
      kind: 'math',
      latex:
        '\\dfrac{V_C}{V_{in}} = \\dfrac{1}{1 - \\omega^2 L C + j\\omega R C}, \\quad \\left|\\dfrac{V_C}{V_{in}}\\right|_{f_0} = Q, \\quad \\varphi_{f_0} = -90^\\circ',
    },
  ],
  requires: {
    parts: ['Resistor 47 Ω', 'Inductor 10 mH', 'Capacitor 100 nF'],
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
    { do: 'part', type: 'capacitor', ref: 'C1', x: -200, y: 130, set: { capacitance: C } },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'Resonance',
      columns: [
        { id: 'f', label: 'Resonant frequency found', unit: 'Hz' },
        { id: 'fe', label: 'f₀ expected', unit: 'Hz' },
        { id: 'q', label: 'Gain at resonance (Q)' },
        { id: 'qe', label: 'Q expected' },
        { id: 'qc', label: 'Q = √(L/C) / R' },
        { id: 'bw', label: 'Bandwidth f₀ / Q', unit: 'Hz' },
      ],
      rows: [
        {
          label: 'Series RLC',
          cells: {
            f: { kind: 'task', task: 'f-res' },
            fe: { kind: 'expected', task: 'f-res' },
            q: { kind: 'task', task: 'gain-res' },
            qe: { kind: 'expected', task: 'gain-res' },
            qc: {
              kind: 'formula',
              formula:
                "sqrt(part('L1','inductance') / part('C1','capacitance')) / part('R1','resistance')",
              unit: '',
            },
            bw: { kind: 'formula', formula: 'f / q', unit: 'Hz' },
          },
        },
      ],
    },
    {
      title: 'Below, at and above resonance',
      columns: [
        { id: 'gain', label: 'Gain' },
        { id: 'gainExpected', label: 'Gain expected' },
        { id: 'phase', label: 'Phase', unit: '°' },
        { id: 'phaseExpected', label: 'Phase expected', unit: '°' },
      ],
      rows: [
        {
          label: 'Half the resonant frequency',
          cells: {
            gain: { kind: 'task', task: `gain-${LOW}` },
            gainExpected: { kind: 'expected', task: `gain-${LOW}` },
            phase: { kind: 'task', task: `phase-${LOW}` },
            phaseExpected: { kind: 'expected', task: `phase-${LOW}` },
          },
        },
        {
          label: 'Resonant frequency',
          cells: {
            gain: { kind: 'task', task: 'gain-res' },
            gainExpected: { kind: 'expected', task: 'gain-res' },
            phase: { kind: 'text', text: '-90 (set)' },
            phaseExpected: { kind: 'text', text: '-90' },
          },
        },
        {
          label: 'Twice the resonant frequency',
          cells: {
            gain: { kind: 'task', task: `gain-${HIGH}` },
            gainExpected: { kind: 'expected', task: `gain-${HIGH}` },
            phase: { kind: 'task', task: `phase-${HIGH}` },
            phaseExpected: { kind: 'expected', task: `phase-${HIGH}` },
          },
        },
      ],
    },
  ],
  expectedObservations: [
    'The phase of channel 2 against channel 1 is -90° at about 5.03 kHz, and nowhere else near.',
    'At that frequency channel 2 is much larger than channel 1: its gain is 6.7, the Q of the circuit, though the generator is set to only 2 V.',
    'At 2516 Hz the gain is 1.33 and the phase is -5.7°: the capacitor sees a little more than the source.',
    'At 10 kHz the gain is 0.33 and the phase is -174°: the output is small and nearly upside down.',
    'The gain rises to a peak at resonance and falls on both sides, the peak being the narrower the greater the Q.',
  ],
  equations: [
    { label: 'Resonant frequency', latex: 'f_0 = \\dfrac{1}{2\\pi\\sqrt{LC}}' },
    { label: 'Quality factor', latex: 'Q = \\dfrac{1}{R}\\sqrt{\\dfrac{L}{C}}' },
    { label: 'Bandwidth', latex: 'BW = f_2 - f_1 = f_0 / Q' },
    {
      label: 'Voltage across the capacitor',
      latex: '\\dfrac{V_C}{V_{in}} = \\dfrac{1}{1 - \\omega^2 LC + j\\omega RC}',
    },
    { label: 'Impedance', latex: 'Z = R + j\\left(\\omega L - \\dfrac{1}{\\omega C}\\right)' },
  ],
  analysis: [
    {
      kind: 'p',
      text: 'Compare the frequency you tuned to with the f₀ the values of L₁ and C₁ give, and the gain there with the Q from the second table. The bandwidth in the first table is the width of the peak between the points where the gain is 0.707 of its peak. Then look at the three rows of the second table: below resonance the phase is between 0° and -90°, at resonance it is -90°, above it is between -90° and -180°.',
    },
    {
      kind: 'p',
      text: 'A Q of 6.7 means that the capacitor has 6.7 times the voltage of the source across it at resonance, and the inductor does too, in antiphase: the two cancel in the series circuit, and the resistor alone has the source’s voltage. The voltage across a part of a circuit can be larger than the source’s.',
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'What are the reactances of L1 and C1 at resonance, and what is the impedance of the circuit?',
      answer:
        'Both are 316 Ω (√(L/C)), and they cancel: the impedance is R1 alone, 47 Ω (97 Ω with the generator’s own 50 Ω).',
    },
    {
      id: 'q2',
      text: 'How would the resonant frequency and the Q change if C1 were 400 nF?',
      answer:
        'f₀ would be halved, to 2.52 kHz. Q = √(L/C)/R would be halved too, to 3.4, because √(L/C) halves.',
    },
    {
      id: 'q3',
      text: 'Why can the voltage across C1 be larger than the 2 V of the generator?',
      answer:
        'Energy passes between the inductor and the capacitor, and the current is limited only by the small resistance. The capacitor’s voltage is the current times its reactance, which is Q times the source’s. The voltage across the inductor is as large and opposite, so across both together it is zero.',
    },
    {
      id: 'q4',
      text: 'The phase is -90° at one frequency and the gain is greatest at nearly the same one. Are they the same frequency?',
      answer:
        'Nearly. The phase is -90° at exactly f₀. The gain across the capacitor peaks at f₀ √(1 - 1/(2Q²)), a little lower, for a Q of 6.7 about 0.4 % lower.',
    },
  ],
  solution: [
    { do: 'seat', ref: 'R1', at: 'e1' },
    { do: 'seat', ref: 'L1', at: 'd5' },
    { do: 'seat', ref: 'C1', at: 'c9' },
    { do: 'lead', from: `${GEN}.OUT`, to: 'a1' },
    { do: 'set', ref: GEN, key: 'output', value: true },
    { do: 'lead', from: `${SCOPE}.CH1G`, to: 'a10' },
    { do: 'lead', from: `${SCOPE}.CH2G`, to: 'b10' },
    { do: 'lead', from: `${SCOPE}.CH1`, to: 'b1' },
    { do: 'lead', from: `${SCOPE}.CH2`, to: 'b9' },
    setScope('ch2On', true),
    ...setGenerator({ shape: 'sine', amplitude: 2, frequency: RES }),
    setScope('timeDiv', TIME_BASE[RES]),
    { do: 'record', task: 'f-res' },
    { do: 'record', task: 'gain-res' },
    ...[LOW, HIGH].flatMap((f) => [
      ...setGenerator({ frequency: f }),
      setScope('timeDiv', TIME_BASE[f as keyof typeof TIME_BASE]),
      { do: 'record', task: `gain-${f}` } as const,
      { do: 'record', task: `phase-${f}` } as const,
    ]),
  ],
};

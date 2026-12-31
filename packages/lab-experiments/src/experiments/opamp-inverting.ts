import type { Experiment, SolutionStep, Step, Task } from '../types.ts';
import { GEN, SCOPE } from './acKit.ts';
import { partIs, psuOn, setPsu } from './anaKit.ts';
import {
  acSettings,
  gainTask,
  opampBuild,
  opampStart,
  outputTask,
  psuAt,
  recorded,
  stageDiagram,
  supplyStep,
  within,
} from './opampKit.ts';

const RI = "part('R2','resistance')";
const RF = "part('R1','resistance')";
const MODEL = "'LM741'";
const DC = (vin: string): string =>
  `oainv('re',${MODEL},0.001,${RI},${RF})*${vin}+oaoff(${MODEL},${RI},${RF},0)`;
const FC = 90900;

const tasks: Task[] = [
  ...[0.2, 0.5].map((v) =>
    outputTask({
      id: `vo-${v}`,
      label: `Output with the input at ${v} V and the gain at −10`,
      expected: DC(`part('PSU3','voltage')`),
      tolerance: within(0.02, 0.01),
      requires: [psuAt('PSU3', v), partIs('R1', 'resistance', 10000)],
      setup: `Set PSU3 to ${v} V (R1 10 kΩ, R2 1 kΩ).`,
    }),
  ),
  outputTask({
    id: 'vo-1.2',
    label: 'Output with the input at 1.2 V: more than the supply can give',
    expected: `oaclip(${DC("part('PSU3','voltage')")},${MODEL},9,-9)`,
    tolerance: within(0.03, 0.1),
    requires: [psuAt('PSU3', 1.2), partIs('R1', 'resistance', 10000)],
    setup: 'Set PSU3 to 1.2 V (R1 10 kΩ, R2 1 kΩ).',
  }),
  gainTask({
    id: 'gain-1k',
    label: 'Gain of the amplifier at 1 kHz',
    quantity: 'gain',
    expected: `oainv('gain',${MODEL},part('FG1','frequency'),${RI},${RF})`,
    tolerance: within(0.03),
    f: 1000,
    amplitude: 0.1,
  }),
  gainTask({
    id: 'phase-1k',
    label: 'Phase of the output against the input at 1 kHz',
    quantity: 'phase',
    expected: `oainv('phase',${MODEL},part('FG1','frequency'),${RI},${RF})`,
    tolerance: { absolute: 3 },
    f: 1000,
    amplitude: 0.1,
  }),
  gainTask({
    id: 'gain-fc',
    label:
      'Gain of the amplifier at 90.9 kHz, where the gain-bandwidth product says it has fallen by 3 dB',
    quantity: 'gain',
    expected: `oainv('gain',${MODEL},part('FG1','frequency'),${RI},${RF})`,
    tolerance: within(0.04),
    f: FC,
    amplitude: 0.1,
  }),
  gainTask({
    id: 'phase-fc',
    label: 'Phase of the output against the input at 90.9 kHz',
    quantity: 'phase',
    expected: `oainv('phase',${MODEL},part('FG1','frequency'),${RI},${RF})`,
    tolerance: { absolute: 4 },
    f: FC,
    amplitude: 0.1,
  }),
  outputTask({
    id: 'vo-offset',
    label: 'Output with the input at 0 V and the gain at −100',
    expected: `oaoff(${MODEL},${RI},${RF},0)`,
    tolerance: within(0.05, 0.003),
    requires: [psuAt('PSU3', 0), partIs('R1', 'resistance', 100000)],
    setup: 'Set R1 to 100 kΩ and PSU3 to 0 V, with its output on.',
  }),
];

const steps: Step[] = [
  supplyStep,
  {
    id: 'place',
    text: 'Push R1 (10 kΩ, the feedback resistor) into b3, R2 (1 kΩ, the input resistor) into i2 and R3 (10 kΩ, the load) into a10. Join R1’s far end (column 7) to pin 2, pin 3 to the common, the output (pin 6) to the load, and the load to the common.',
    why: 'The signal goes in through R2 to the inverting input, pin 2. R1 feeds the output back to it. The non-inverting input, pin 3, is at the common, so feedback holds pin 2 at the common too (a virtual earth), and the current in R2 has nowhere to go but through R1: V_out = −(R1 / R2) V_in.',
    hint: 'Jumpers: c7 to h2 (R1 to pin 2), g3 to f20 (pin 3 to the common), c3 to c10 (pin 6 to the load), b14 to a22 (the load to the common).',
    done: {
      kind: 'all',
      checks: [
        { kind: 'partPlaced', ref: 'R1', on: 'board' },
        { kind: 'partPlaced', ref: 'R2', on: 'board' },
        { kind: 'partPlaced', ref: 'R3', on: 'board' },
        { kind: 'joined', a: 'R1.A', b: 'U1.6' },
        { kind: 'joined', a: 'R1.B', b: 'U1.2' },
        { kind: 'joined', a: 'R2.A', b: 'U1.2' },
        { kind: 'joined', a: 'U1.3', b: 'PSU1.NEG' },
        { kind: 'joined', a: 'R3.A', b: 'U1.6' },
        { kind: 'joined', a: 'R3.B', b: 'PSU1.NEG' },
      ],
    },
  },
  {
    id: 'input',
    text: 'Join the plus of PSU3 and the OUT socket of the generator to the far end of R2 (column 6), and their returns to the common (PSU3 minus to j20, generator GND to g20).',
    why: 'PSU3 gives a DC input and the generator an AC one, never both at once: a supply that is on holds its output still, and a generator that is on is not a DC source.',
    hint: 'Leads from PSU3.POS to j6, PSU3.NEG to j20, FG1.OUT to h6 and FG1.GND to g20.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'PSU3.POS', b: 'R2.B' },
        { kind: 'joined', a: 'FG1.OUT', b: 'R2.B' },
        { kind: 'joined', a: 'PSU3.NEG', b: 'PSU1.NEG' },
        { kind: 'joined', a: 'FG1.GND', b: 'PSU1.NEG' },
      ],
    },
  },
  {
    id: 'meters',
    text: 'Join DMM1 across the load (VΩ to column 3, COM to the common at e20), on DC volts. Put channel 1 of the scope on the input (g6) and channel 2 on the output (a3), both clips on the common, and switch channel 2 on.',
    why: 'The multimeter reads DC outputs. The scope shows the input and the output together, so that their ratio is the gain and their delay the phase.',
    hint: 'Leads from DMM1.VΩ to d3, DMM1.COM to e20, OSC1.CH1 to g6, OSC1.CH1G to i20, OSC1.CH2 to a3 and OSC1.CH2G to b22.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'DMM1.VΩ', b: 'R3.A' },
        { kind: 'joined', a: 'DMM1.COM', b: 'R3.B' },
        { kind: 'meterMode', instrument: 'DMM1', mode: 'vdc' },
        { kind: 'joined', a: 'OSC1.CH1', b: 'R2.B' },
        { kind: 'joined', a: 'OSC1.CH2', b: 'R3.A' },
        { kind: 'joined', a: 'OSC1.CH1G', b: 'R3.B' },
        { kind: 'joined', a: 'OSC1.CH2G', b: 'R3.B' },
        { kind: 'settingIs', instrument: SCOPE, key: 'ch2On', value: true },
      ],
    },
  },
  {
    id: 'dc',
    text: 'Switch PSU3 on and set it to 0.2 V, 0.5 V and 1.2 V in turn, and read the output at each.',
    why: 'The gain is −10, so 0.2 V gives −2 V and 0.5 V gives −5 V. At 1.2 V the amplifier would need −12 V and has only a supply of 9 V: its output stops at the supply less 1.5 V, and the gain no longer holds.',
    done: recorded(['vo-0.2', 'vo-0.5', 'vo-1.2']),
  },
  {
    id: 'ac',
    text: 'Switch PSU3 off. Set the generator to a sine of 0.1 V at 1 kHz, the time base to 1 ms, and read the gain and the phase on the scope. Then set it to 90.9 kHz, the time base to 10 µs, and read them again.',
    why: 'At 1 kHz the loop gain is a thousand: the gain is the ratio of the resistors and the output is upside down, 180°. The op-amp’s gain falls with frequency, at 20 dB a decade, from a corner of 5 Hz: the gain-bandwidth product of 1 MHz. At 90.9 kHz the loop gain has fallen to the point where the closed-loop gain is 3 dB down and the phase has moved by 45°.',
    done: recorded(['gain-1k', 'phase-1k', 'gain-fc', 'phase-fc']),
  },
  {
    id: 'offset',
    text: 'Switch the generator off, set R1 to 100 kΩ (a gain of −100) and PSU3 to 0 V with its output on, and read the output on the multimeter.',
    why: 'With nothing at the input the output should be zero. It is 0.108 V: the input offset voltage of the LM741, 1 mV, is amplified by the gain of the non-inverting side, 101, and the input bias current of 70 nA flows through R1 (7 mV).',
    done: recorded(['vo-offset']),
  },
];

const solution: SolutionStep[] = [
  ...opampBuild(),
  { do: 'seat', ref: 'R1', at: 'b3' },
  { do: 'seat', ref: 'R2', at: 'i2' },
  { do: 'seat', ref: 'R3', at: 'a10' },
  { do: 'lead', from: 'c7', to: 'h2' },
  { do: 'lead', from: 'g3', to: 'f20' },
  { do: 'lead', from: 'c3', to: 'c10' },
  { do: 'lead', from: 'b14', to: 'a22' },
  { do: 'lead', from: 'PSU3.POS', to: 'j6' },
  { do: 'lead', from: 'PSU3.NEG', to: 'j20' },
  { do: 'lead', from: `${GEN}.OUT`, to: 'h6' },
  { do: 'lead', from: `${GEN}.GND`, to: 'g20' },
  { do: 'lead', from: 'DMM1.VΩ', to: 'd3' },
  { do: 'lead', from: 'DMM1.COM', to: 'e20' },
  { do: 'set', ref: 'DMM1', key: 'mode', value: 'vdc' },
  { do: 'lead', from: `${SCOPE}.CH1`, to: 'g6' },
  { do: 'lead', from: `${SCOPE}.CH1G`, to: 'i20' },
  { do: 'lead', from: `${SCOPE}.CH2`, to: 'a3' },
  { do: 'lead', from: `${SCOPE}.CH2G`, to: 'b22' },
  { do: 'set', ref: SCOPE, key: 'ch2On', value: true },
  ...psuOn('PSU3'),
  ...[0.2, 0.5, 1.2].flatMap((v) => [
    setPsu('PSU3', v),
    { do: 'record', task: `vo-${v}` } as const,
  ]),
  { do: 'set', ref: 'PSU3', key: 'output', value: false },
  ...acSettings(1000, 0.1),
  { do: 'record', task: 'gain-1k' },
  { do: 'record', task: 'phase-1k' },
  ...acSettings(FC, 0.1),
  { do: 'record', task: 'gain-fc' },
  { do: 'record', task: 'phase-fc' },
  { do: 'set', ref: GEN, key: 'output', value: false },
  { do: 'set', ref: 'R1', key: 'resistance', value: 100000 },
  { do: 'set', ref: 'PSU3', key: 'output', value: true },
  setPsu('PSU3', 0),
  { do: 'record', task: 'vo-offset' },
];

export const opampInverting: Experiment = {
  slug: 'opamp-inverting',
  title: 'Op-amp inverting amplifier: gain, bandwidth and offset',
  group: 'electronics',
  level: 3,
  minutes: 60,
  objective:
    'Build an inverting amplifier of gain −10 on an LM741 and measure its DC gain, its saturation, its gain and phase at 1 kHz and at the frequency where the gain-bandwidth product has taken it 3 dB down, and the output offset that the input offset voltage and the bias current give with a gain of −100. Compare each reading with the feedback equations solved with the amplifier’s gain, its single pole, its offset and its bias currents.',
  theory: [
    {
      kind: 'p',
      text: 'With negative feedback and a gain A that is large, the inverting input is held at the same voltage as the non-inverting one, the common, so the input current V_in / R_i must flow through R_f: V_out = −(R_f / R_i) V_in. With a finite gain A the gain is −(R_f / R_i) / (1 + (1 + R_f / R_i) / A), a part in a thousand lower with A = 2 × 10^5 and a closed-loop gain of 10. The amplifier’s gain falls as A(f) = A_0 / (1 + j f / f_p) with f_p = GBW / A_0 = 5 Hz, so the closed-loop gain has its corner at GBW / (1 + R_f / R_i) = 91 kHz: the gain times the bandwidth is constant.',
    },
    {
      kind: 'math',
      latex:
        'A_v = -\\dfrac{R_f/R_i}{1 + (1 + R_f/R_i)/A}, \\quad f_c = \\dfrac{GBW}{1 + R_f/R_i}, \\quad V_{os,out} = \\left(1 + \\dfrac{R_f}{R_i}\\right)V_{os} + I_{B-} R_f',
    },
    {
      kind: 'p',
      text: 'The output cannot go beyond the supply less a margin of 1.5 V in the model, so at 1.2 V in the output stops at −7.5 V. And with the input at zero, the input offset voltage of the LM741 (1 mV, typical) times 101 and the bias current of 70 nA through R_f give the output a voltage that a perfect amplifier would not have.',
    },
  ],
  requires: {
    parts: ['Op-amp LM741', 'Resistor 10 kΩ (2)', 'Resistor 1 kΩ'],
    instruments: ['DC power supply (3)', 'Multimeter', 'Function generator', 'Oscilloscope'],
  },
  diagram: stageDiagram('opamp-inverting', 'An inverting amplifier', 'inverting'),
  reference: 'topology',
  compare: false,
  bench: {},
  start: opampStart([
    { do: 'part', type: 'resistor', ref: 'R1', x: -260, y: 130, set: { resistance: 10000 } },
    { do: 'part', type: 'resistor', ref: 'R2', x: -210, y: 130, set: { resistance: 1000 } },
    { do: 'part', type: 'resistor', ref: 'R3', x: -160, y: 130, set: { resistance: 10000 } },
  ]),
  steps,
  tasks,
  tables: [
    {
      title: 'DC gain and saturation',
      columns: [
        { id: 'vin', label: 'Input', unit: 'V' },
        { id: 'vo', label: 'Output', unit: 'V' },
        { id: 've', label: 'Expected', unit: 'V' },
        { id: 'gain', label: 'Output / input' },
      ],
      rows: [0.2, 0.5, 1.2].map((v) => ({
        label: `${v} V`,
        cells: {
          vin: { kind: 'text', text: String(v) },
          vo: { kind: 'task', task: `vo-${v}` },
          ve: { kind: 'expected', task: `vo-${v}` },
          gain: { kind: 'formula', formula: `vo / ${v}`, unit: '', digits: 4 },
        },
      })),
    },
    {
      title: 'Frequency response',
      columns: [
        { id: 'g1', label: 'Gain at 1 kHz' },
        { id: 'g2', label: 'Gain at 90.9 kHz' },
        { id: 'ratio', label: 'Ratio of the two' },
        { id: 'gbw', label: 'Gain × frequency at 90.9 kHz', unit: 'Hz' },
      ],
      rows: [
        {
          label: 'Measured',
          cells: {
            g1: { kind: 'task', task: 'gain-1k' },
            g2: { kind: 'task', task: 'gain-fc' },
            ratio: { kind: 'formula', formula: "t('gain-fc') / t('gain-1k')", unit: '', digits: 3 },
            gbw: { kind: 'formula', formula: "t('gain-fc') * 90900", unit: 'Hz', digits: 3 },
          },
        },
        {
          label: 'Expected',
          cells: {
            g1: { kind: 'expected', task: 'gain-1k' },
            g2: { kind: 'expected', task: 'gain-fc' },
            ratio: { kind: 'formula', formula: "e('gain-fc') / e('gain-1k')", unit: '', digits: 3 },
            gbw: { kind: 'formula', formula: "e('gain-fc') * 90900", unit: 'Hz', digits: 3 },
          },
        },
      ],
    },
    {
      title: 'Offset',
      columns: [
        { id: 'vo', label: 'Output with the input at 0 V', unit: 'V' },
        { id: 've', label: 'Expected', unit: 'V' },
      ],
      rows: [
        {
          label: 'Gain −100',
          cells: {
            vo: { kind: 'task', task: 'vo-offset' },
            ve: { kind: 'expected', task: 'vo-offset' },
          },
        },
      ],
    },
  ],
  expectedObservations: [
    'The output is −2.00 V for 0.2 V in and −5.00 V for 0.5 V in, plus about 11 mV of offset: the gain is −10.',
    'With 1.2 V in the output is stopped at −7.5 V. The amplifier is saturated, and more input changes nothing.',
    'At 1 kHz the gain is 10.0 and the phase is 180°. At 90.9 kHz the gain has fallen to 7.07, 0.707 of its low-frequency value, and the phase has moved 45° from the 180° of the low frequencies, to 135°.',
    'With the input at zero and the gain at −100 the output is 0.108 V, not zero: 0.101 V from the offset voltage and 0.007 V from the bias current in the feedback resistor.',
  ],
  equations: [
    { label: 'Gain', latex: 'A_v = -\\dfrac{R_f/R_i}{1 + (1 + R_f/R_i)/A(f)}' },
    { label: 'Open-loop gain', latex: 'A(f) = \\dfrac{A_0}{1 + jf/f_p}, \\quad f_p = GBW/A_0' },
    { label: 'Closed-loop bandwidth', latex: 'f_c = GBW / (1 + R_f/R_i)' },
    { label: 'Output offset', latex: 'V_{o} = (1 + R_f/R_i)V_{os} + I_{B-} R_f' },
  ],
  analysis: [
    {
      kind: 'p',
      text: 'The second table compares the gain at 90.9 kHz with that at 1 kHz: the ratio is 1/√2 because the corner of the closed loop is there. Multiplying the gain by the frequency gives the gain-bandwidth product, 1 MHz less the factor of (1 + 1/10) between the closed-loop gain of 10 and the noise gain of 11. Change R_f to 100 kΩ and R_i to 1 kΩ and see that the corner moves to 9.9 kHz: ten times the gain, a tenth of the bandwidth.',
    },
    {
      kind: 'p',
      text: 'The offset of the third table is the practical limit that a perfect amplifier does not have. It is the reason that DC amplifiers have trimmers, and that a resistor equal to R_i ‖ R_f is put in series with the non-inverting input so that the bias currents cancel.',
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'Why is the input of the inverting amplifier called a virtual earth?',
      answer:
        'The feedback keeps the inverting input at the voltage of the non-inverting one, the common, without joining it to it: any current into the node is taken away through R_f.',
    },
    {
      id: 'q2',
      text: 'What is the input resistance of the inverting amplifier, and what does it mean for the source?',
      answer:
        'R_i, because the other end of R_i is a virtual earth. The source has to drive 1 kΩ: the generator’s 50 Ω is a 5 % error in the gain when R_i is only 1 kΩ.',
    },
    {
      id: 'q3',
      text: 'The gain at 90.9 kHz is 7.07 instead of 10. What would it be with R_f = 100 kΩ at the same frequency?',
      answer:
        'The noise gain is 101 and the corner 9.9 kHz, so at 90.9 kHz the gain is 100 / √(1 + (90.9 / 9.9)²) = 10.8: a tenth of the low-frequency value.',
    },
  ],
  solution,
};

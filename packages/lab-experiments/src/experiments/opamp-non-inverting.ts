import type { Experiment, SolutionStep, Step, Task } from '../types.ts';
import { GEN, SCOPE, coupling, transferTask, waveTask } from './acKit.ts';
import { partIs, psuOn, setPsu } from './anaKit.ts';
import {
  acChecks,
  acSettings,
  opampBuild,
  opampStart,
  outputTask,
  psuAt,
  recorded,
  stageDiagram,
  supplyStep,
  within,
} from './opampKit.ts';

const MODEL = "'LM741'";
const RG = "part('R2','resistance')";
const RF = "part('R1','resistance')";
const FC = 90900;

const gain = (
  id: string,
  label: string,
  quantity: 'gain' | 'phase',
  f: number,
  amplitude: number,
  tolerance: Task['tolerance'],
  extra: Task['requires'] = [],
): Task =>
  transferTask({
    id,
    label,
    quantity,
    input: 'U1.3',
    output: 'R3.A',
    ground: 'R3.B',
    expected: `oanon('${quantity}',${MODEL},part('FG1','frequency'),${RG},${RF})`,
    tolerance,
    requires: [...acChecks(f, amplitude), ...extra],
    setup: `Set the generator to a sine of ${amplitude} V at ${f} Hz and the time base to show two periods or more.`,
  });

const tasks: Task[] = [
  outputTask({
    id: 'vo-0.2',
    label: 'Output with the input at 0.2 V and the gain at 11',
    expected: `oanon('re',${MODEL},0.001,${RG},${RF})*part('PSU3','voltage')+oaoff(${MODEL},${RG},${RF},0)`,
    tolerance: within(0.02, 0.01),
    requires: [psuAt('PSU3', 0.2), partIs('R1', 'resistance', 10000)],
    setup: 'Set PSU3 to 0.2 V (R1 10 kΩ, R2 1 kΩ).',
  }),
  gain('gain-1k', 'Gain of the amplifier at 1 kHz', 'gain', 1000, 0.1, within(0.03)),
  gain('phase-1k', 'Phase of the output against the input at 1 kHz', 'phase', 1000, 0.1, {
    absolute: 3,
  }),
  gain(
    'gain-fc',
    'Gain of the amplifier at 90.9 kHz, where it has fallen by 3 dB',
    'gain',
    FC,
    0.1,
    within(0.04),
  ),
  gain('phase-fc', 'Phase of the output against the input at 90.9 kHz', 'phase', FC, 0.1, {
    absolute: 4,
  }),
  gain('gain-follower', 'Gain of the follower at 1 kHz', 'gain', 1000, 0.5, within(0.02), [
    partIs('R1', 'resistance', 1),
    partIs('R2', 'resistance', 1e9),
  ]),
  gain(
    'gain-follower-1M',
    'Gain of the follower at 1 MHz, the gain-bandwidth product',
    'gain',
    1e6,
    0.05,
    within(0.05),
    [partIs('R1', 'resistance', 1), partIs('R2', 'resistance', 1e9)],
  ),
  waveTask({
    id: 'rise-follower',
    label: 'Rise time of the follower’s output for a step of 8 V (10 % to 90 %)',
    channel: 'ch2',
    at: 'R3.A',
    ground: 'R3.B',
    quantity: 'riseTime',
    expected: `oarise(${MODEL},8,1000000)`,
    unit: 's',
    tolerance: within(0.1),
    requires: [
      { kind: 'settingIs', instrument: GEN, key: 'shape', value: 'square' },
      { kind: 'setting', instrument: GEN, key: 'amplitude', within: [3.99, 4.01] },
      { kind: 'setting', instrument: GEN, key: 'frequency', within: [4900, 5100] },
      { kind: 'setting', instrument: SCOPE, key: 'timeDiv', within: [4e-5, 1e-4] },
      coupling('ch2', 'dc'),
      partIs('R1', 'resistance', 1),
      partIs('R2', 'resistance', 1e9),
    ],
    setup:
      'Set the generator to a square wave of 4 V at 5 kHz, the time base to 50 µs, and channel 2 to DC coupling.',
  }),
];

const steps: Step[] = [
  supplyStep,
  {
    id: 'place',
    text: 'Push R1 (10 kΩ, the feedback resistor) into b3, R2 (1 kΩ, from the inverting input to the common) into i2 and R3 (10 kΩ, the load) into a10. Join R1’s far end (column 7) to pin 2, R2’s far end (column 6) to the common, the output (pin 6) to the load, and the load to the common.',
    why: 'The signal now goes to the non-inverting input, pin 3. R1 and R2 divide the output back to pin 2; feedback holds pin 2 at the voltage of pin 3, so the output is the input times (R1 + R2) / R2 = 1 + R1 / R2. The input resistance is that of the op-amp, 2 MΩ: the source is not loaded.',
    hint: 'Jumpers: c7 to h2, j6 to f20, c3 to c10, b14 to a22.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'partPlaced', ref: 'R1', on: 'board' },
        { kind: 'partPlaced', ref: 'R2', on: 'board' },
        { kind: 'partPlaced', ref: 'R3', on: 'board' },
        { kind: 'joined', a: 'R1.A', b: 'U1.6' },
        { kind: 'joined', a: 'R1.B', b: 'U1.2' },
        { kind: 'joined', a: 'R2.A', b: 'U1.2' },
        { kind: 'joined', a: 'R2.B', b: 'PSU1.NEG' },
        { kind: 'joined', a: 'R3.A', b: 'U1.6' },
        { kind: 'joined', a: 'R3.B', b: 'PSU1.NEG' },
      ],
    },
  },
  {
    id: 'input',
    text: 'Join the plus of PSU3 to pin 3 (g3) and its minus to the common (j20), the OUT socket of the generator to pin 3 (h3) and its GND to the common (g20).',
    why: 'The input is on pin 3. PSU3 gives a DC input and the generator an AC one, never both at once.',
    hint: 'Leads from PSU3.POS to g3, PSU3.NEG to j20, FG1.OUT to h3 and FG1.GND to g20.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'PSU3.POS', b: 'U1.3' },
        { kind: 'joined', a: 'FG1.OUT', b: 'U1.3' },
        { kind: 'joined', a: 'PSU3.NEG', b: 'PSU1.NEG' },
        { kind: 'joined', a: 'FG1.GND', b: 'PSU1.NEG' },
      ],
    },
  },
  {
    id: 'meters',
    text: 'Join DMM1 across the load (VΩ to d3, COM to e20) on DC volts. Put channel 1 of the scope on pin 3 (i3) and channel 2 on the output (a3), both clips on the common, and switch channel 2 on.',
    why: 'The multimeter reads the DC output. The scope shows input and output together.',
    hint: 'Leads from OSC1.CH1 to i3, OSC1.CH1G to i20, OSC1.CH2 to a3 and OSC1.CH2G to b22.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'DMM1.VΩ', b: 'R3.A' },
        { kind: 'joined', a: 'DMM1.COM', b: 'R3.B' },
        { kind: 'meterMode', instrument: 'DMM1', mode: 'vdc' },
        { kind: 'joined', a: 'OSC1.CH1', b: 'U1.3' },
        { kind: 'joined', a: 'OSC1.CH2', b: 'R3.A' },
        { kind: 'joined', a: 'OSC1.CH1G', b: 'R3.B' },
        { kind: 'joined', a: 'OSC1.CH2G', b: 'R3.B' },
        { kind: 'settingIs', instrument: SCOPE, key: 'ch2On', value: true },
      ],
    },
  },
  {
    id: 'dc',
    text: 'Switch PSU3 on and set it to 0.2 V. Read the output.',
    why: 'The gain is 1 + 10 k / 1 k = 11, so 0.2 V gives 2.2 V, plus the 11 mV of offset that the same gain gives the LM741’s offset voltage.',
    done: recorded(['vo-0.2']),
  },
  {
    id: 'ac',
    text: 'Switch PSU3 off. Set the generator to a sine of 0.1 V at 1 kHz and the time base to 1 ms, and read the gain and the phase. Then set it to 90.9 kHz, the time base to 10 µs, and read them again.',
    why: 'The output is in phase with the input, 0°, and the gain is 11. At 90.9 kHz, GBW / 11, the gain has fallen to 11 / √2 = 7.78 and the output lags the input by 45°.',
    done: recorded(['gain-1k', 'phase-1k', 'gain-fc', 'phase-fc']),
  },
  {
    id: 'follower',
    text: 'Make a voltage follower: set R1 to 1 Ω and R2 to 1 GΩ. Read the gain at 1 kHz with the generator at 0.5 V, then at 1 MHz with it at 0.05 V and the time base at 1 µs.',
    why: 'With no resistor to the common and none in the feedback, the output is the input: gain 1. A follower has the whole gain-bandwidth product as its bandwidth, 1 MHz: at 1 MHz the gain has fallen to 0.707. The amplitude is kept to 50 mV there because a larger sine at 1 MHz would ask for more than the slew rate allows.',
    done: recorded(['gain-follower', 'gain-follower-1M']),
  },
  {
    id: 'slew',
    text: 'Set the generator to a square wave of 4 V at 5 kHz and the time base to 50 µs, with channel 2 on DC, and read the rise time of the output.',
    why: 'A step of 8 V cannot be followed faster than the slew rate, 0.5 V per microsecond: the 10 % to 90 % of 8 V is 6.4 V, and it takes 12.8 µs. The edge is a straight ramp, which the small-signal bandwidth would make an exponential of 0.35 µs.',
    done: recorded(['rise-follower']),
  },
];

const solution: SolutionStep[] = [
  ...opampBuild(),
  { do: 'seat', ref: 'R1', at: 'b3' },
  { do: 'seat', ref: 'R2', at: 'i2' },
  { do: 'seat', ref: 'R3', at: 'a10' },
  { do: 'lead', from: 'c7', to: 'h2' },
  { do: 'lead', from: 'j6', to: 'f20' },
  { do: 'lead', from: 'c3', to: 'c10' },
  { do: 'lead', from: 'b14', to: 'a22' },
  { do: 'lead', from: 'PSU3.POS', to: 'g3' },
  { do: 'lead', from: 'PSU3.NEG', to: 'j20' },
  { do: 'lead', from: `${GEN}.OUT`, to: 'h3' },
  { do: 'lead', from: `${GEN}.GND`, to: 'g20' },
  { do: 'lead', from: 'DMM1.VΩ', to: 'd3' },
  { do: 'lead', from: 'DMM1.COM', to: 'e20' },
  { do: 'set', ref: 'DMM1', key: 'mode', value: 'vdc' },
  { do: 'lead', from: `${SCOPE}.CH1`, to: 'i3' },
  { do: 'lead', from: `${SCOPE}.CH1G`, to: 'i20' },
  { do: 'lead', from: `${SCOPE}.CH2`, to: 'a3' },
  { do: 'lead', from: `${SCOPE}.CH2G`, to: 'b22' },
  { do: 'set', ref: SCOPE, key: 'ch2On', value: true },
  ...psuOn('PSU3'),
  setPsu('PSU3', 0.2),
  { do: 'record', task: 'vo-0.2' },
  { do: 'set', ref: 'PSU3', key: 'output', value: false },
  ...acSettings(1000, 0.1),
  { do: 'record', task: 'gain-1k' },
  { do: 'record', task: 'phase-1k' },
  ...acSettings(FC, 0.1),
  { do: 'record', task: 'gain-fc' },
  { do: 'record', task: 'phase-fc' },
  { do: 'set', ref: 'R1', key: 'resistance', value: 1 },
  { do: 'set', ref: 'R2', key: 'resistance', value: 1e9 },
  ...acSettings(1000, 0.5),
  { do: 'record', task: 'gain-follower' },
  ...acSettings(1e6, 0.05),
  { do: 'record', task: 'gain-follower-1M' },
  ...acSettings(5000, 4, 'square'),
  { do: 'set', ref: SCOPE, key: 'timeDiv', value: 5e-5 },
  { do: 'set', ref: SCOPE, key: 'ch2Coupling', value: 'dc' },
  { do: 'record', task: 'rise-follower' },
];

export const opampNonInverting: Experiment = {
  slug: 'opamp-non-inverting',
  title: 'Op-amp non-inverting amplifier and follower: gain, bandwidth and slew rate',
  group: 'electronics',
  level: 3,
  minutes: 60,
  objective:
    'Build a non-inverting amplifier of gain 11 on an LM741 and measure its DC gain, its gain and phase at 1 kHz and at its corner, then turn it into a voltage follower and measure its gain at 1 kHz and 1 MHz and the rise time of its output for a large step, which the slew rate limits. Compare each reading with the closed forms of the circuit with the amplifier’s finite gain, its pole and its slew rate.',
  theory: [
    {
      kind: 'p',
      text: 'The output of a non-inverting amplifier is V_out = (1 + R_f / R_g) V_in / (1 + (1 + R_f / R_g) / A). The loop gain is A β with β = R_g / (R_f + R_g), and A falls with frequency from its corner of 5 Hz at 20 dB a decade, so the closed-loop corner is where A β = 1: f_c = GBW β = GBW / (1 + R_f / R_g). A follower has β = 1 and the full gain-bandwidth product of 1 MHz as its bandwidth.',
    },
    {
      kind: 'math',
      latex:
        'A_v = \\dfrac{1 + R_f/R_g}{1 + (1 + R_f/R_g)/A(f)}, \\quad f_c = \\dfrac{GBW}{1 + R_f/R_g}, \\quad SR = \\dfrac{dV}{dt}\\Big|_{max}, \\quad f_{max} = \\dfrac{SR}{2\\pi V_p}',
    },
    {
      kind: 'p',
      text: 'The output of any amplifier can change by only so much in a second. The slew rate of the LM741 is 0.5 V/µs: an output of peak V_p can follow a sine only up to SR / (2π V_p), and a step of 8 V takes at least 16 µs. In the model the input pair of the amplifier is limited to SR / (2π GBW) = 80 mV, which is what a real input stage does, and the output cannot go faster than that drives it.',
    },
  ],
  requires: {
    parts: ['Op-amp LM741', 'Resistor 10 kΩ (2)', 'Resistor 1 kΩ'],
    instruments: ['DC power supply (3)', 'Multimeter', 'Function generator', 'Oscilloscope'],
  },
  diagram: stageDiagram('opamp-non-inverting', 'A non-inverting amplifier', 'non-inverting'),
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
      title: 'Gain and phase',
      columns: [
        { id: 'g1', label: 'Gain at 1 kHz' },
        { id: 'g2', label: 'Gain at 90.9 kHz' },
        { id: 'p2', label: 'Phase at 90.9 kHz', unit: '°' },
        { id: 'gf', label: 'Follower gain at 1 kHz' },
        { id: 'gm', label: 'Follower gain at 1 MHz' },
      ],
      rows: [
        {
          label: 'Measured',
          cells: {
            g1: { kind: 'task', task: 'gain-1k' },
            g2: { kind: 'task', task: 'gain-fc' },
            p2: { kind: 'task', task: 'phase-fc' },
            gf: { kind: 'task', task: 'gain-follower' },
            gm: { kind: 'task', task: 'gain-follower-1M' },
          },
        },
        {
          label: 'Expected',
          cells: {
            g1: { kind: 'expected', task: 'gain-1k' },
            g2: { kind: 'expected', task: 'gain-fc' },
            p2: { kind: 'expected', task: 'phase-fc' },
            gf: { kind: 'expected', task: 'gain-follower' },
            gm: { kind: 'expected', task: 'gain-follower-1M' },
          },
        },
      ],
    },
    {
      title: 'Slew rate',
      columns: [
        { id: 'tr', label: 'Rise time, 10 % to 90 %', unit: 's' },
        { id: 'sr', label: 'Slew rate, 0.8 × 8 V / rise time', unit: 'V/s' },
        { id: 'se', label: 'Of the model', unit: 'V/s' },
      ],
      rows: [
        {
          label: 'Follower, 8 V step',
          cells: {
            tr: { kind: 'task', task: 'rise-follower' },
            sr: {
              kind: 'formula',
              formula: "0.8 * 8 / t('rise-follower')",
              unit: 'V/s',
              digits: 3,
            },
            se: { kind: 'formula', formula: "oaslew('LM741')", unit: 'V/s', digits: 3 },
          },
        },
      ],
    },
  ],
  expectedObservations: [
    'The DC output is 2.2 V plus 11 mV for 0.2 V in: a gain of 11.',
    'At 1 kHz the gain is 11 and the output is in phase with the input. At 90.9 kHz the gain is 7.78 and the phase is −45°.',
    'The follower has a gain of 1.000 at 1 kHz and 0.707 at 1 MHz.',
    'The output of the follower for an 8 V step is a ramp of 0.5 V per microsecond: it takes 12.8 µs from 10 % to 90 %. Without the slew rate it would take 0.35 µs.',
  ],
  equations: [
    { label: 'Gain', latex: 'A_v = (1 + R_f/R_g)/(1 + (1 + R_f/R_g)/A(f))' },
    { label: 'Bandwidth', latex: 'f_c = GBW/(1 + R_f/R_g)' },
    { label: 'Rise time, slew limited', latex: 't_r = 0.8\\,\\Delta V / SR' },
    { label: 'Full-power bandwidth', latex: 'f_{max} = SR/(2\\pi V_p)' },
  ],
  analysis: [
    {
      kind: 'p',
      text: 'The first table compares the gain and phase with the closed form at each frequency. The slew rate in the second table is worked out from the rise time of the step: 0.8 of the step over the time it took, and compares with the 0.5 V/µs of the LM741. Compare the follower’s 1 MHz reading at 50 mV with what it would be at 4 V: a sine of 4 V at 1 MHz would need 25 V/µs, fifty times the slew rate, and the output would be a triangle of a tenth of the size.',
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'Why does a follower have more bandwidth than the amplifier of gain 11?',
      answer:
        'The gain times the bandwidth is constant, GBW: a gain of 1 gives 1 MHz and a gain of 11 gives 91 kHz.',
    },
    {
      id: 'q2',
      text: 'Which limits an amplifier at high frequency and large amplitude: the gain-bandwidth product or the slew rate?',
      answer:
        'The smaller of the two bandwidths: GBW β for a small signal, SR / (2π V_p) for a large one. For the LM741 at 8 V pp, 40 kHz in the first and 20 kHz in the second.',
    },
    {
      id: 'q3',
      text: 'What is the input resistance of this amplifier, and how does it differ from the inverting one?',
      answer:
        'The input resistance of the op-amp, 2 MΩ, multiplied by the loop gain in a real amplifier. The inverting stage has R_i.',
    },
  ],
  solution,
};

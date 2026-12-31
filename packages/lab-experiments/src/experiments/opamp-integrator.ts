import type { Experiment, SolutionStep, Step, Task } from '../types.ts';
import { GEN, SCOPE, coupling, transferTask, waveTask } from './acKit.ts';
import { psuOn, setPsu } from './anaKit.ts';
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
const R = "part('R2','resistance')";
const C = "part('C1','capacitance')";
const RF = "part('R1','resistance')";

const gain = (
  id: string,
  label: string,
  quantity: 'gain' | 'phase',
  f: number,
  tolerance: Task['tolerance'],
): Task =>
  transferTask({
    id,
    label,
    quantity,
    input: 'R2.B',
    output: 'R3.A',
    ground: 'R3.B',
    expected: `oaint('${quantity}',${MODEL},part('FG1','frequency'),${R},${C},${RF})`,
    tolerance,
    requires: acChecks(f, 0.5),
    setup: `Set the generator to a sine of 0.5 V at ${f} Hz and the time base to show two periods or more.`,
  });

const tasks: Task[] = [
  gain('gain-1k', 'Gain of the integrator at 1 kHz', 'gain', 1000, within(0.04)),
  gain('phase-1k', 'Phase of the output against the input at 1 kHz', 'phase', 1000, {
    absolute: 4,
  }),
  gain('gain-10k', 'Gain of the integrator at 10 kHz', 'gain', 10000, within(0.05)),
  waveTask({
    id: 'triangle-vpp',
    label: 'Peak to peak of the output for a square wave of 0.5 V at 1 kHz',
    channel: 'ch2',
    at: 'R3.A',
    ground: 'R3.B',
    quantity: 'vpp',
    expected: `oasq(0.5,part('FG1','frequency'),${R},${C},${RF})`,
    unit: 'V',
    tolerance: within(0.05),
    requires: [...acChecks(1000, 0.5, 'square'), coupling('ch2', 'dc')],
    setup:
      'Set the generator to a square wave of 0.5 V at 1 kHz and the time base to 1 ms, and channel 2 to DC coupling.',
  }),
  outputTask({
    id: 'vo-dc',
    label: 'Output with a DC input of 0.1 V (the feedback resistor limits the DC gain to −22)',
    expected: `oaint('re',${MODEL},0.001,${R},${C},${RF})*part('PSU3','voltage')+oaoff(${MODEL},${R},${RF},0)`,
    tolerance: within(0.03, 0.01),
    requires: [psuAt('PSU3', 0.1)],
    setup: 'Set PSU3 to 0.1 V with its output on.',
  }),
];

const steps: Step[] = [
  supplyStep,
  {
    id: 'place',
    text: 'Push R1 (220 kΩ) into b3, R2 (10 kΩ) into i2 and R3 (10 kΩ, the load) into a10. Put the capacitor C1 (10 nF) between pin 6 and pin 2: its first lead on column 10 (d10, which is joined to pin 6) and its second on column 7 (d7, which is joined to pin 2). Join column 7 to pin 2, pin 3 to the common, pin 6 to the load and the load to the common.',
    why: 'The input resistor R2 turns the input voltage into a current. The capacitor takes the current and its voltage is the integral of it: V_out = −(1 / R C) ∫ V_in dt. R1 across the capacitor gives the integrator a DC path: without it the offsets would charge the capacitor until the output hit the supply.',
    hint: 'Jumpers: c7 to h2, g3 to f20, c3 to c10, b14 to a22; leads from C1.A to d10 and C1.B to d7.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'partPlaced', ref: 'R1', on: 'board' },
        { kind: 'partPlaced', ref: 'R2', on: 'board' },
        { kind: 'partPlaced', ref: 'R3', on: 'board' },
        { kind: 'joined', a: 'C1.A', b: 'U1.6' },
        { kind: 'joined', a: 'C1.B', b: 'U1.2' },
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
    text: 'Join the plus of PSU3 and the OUT socket of the generator to the far end of R2 (j6 and h6), and their returns to the common (j20, g20). Join DMM1 across the load (d3, e20) on DC volts, channel 1 of the scope to the input (g6) and channel 2 to the output (a3), clips on i20 and b22, and switch channel 2 on.',
    why: 'The scope shows the input and the output together: a square wave in and a triangle out.',
    hint: 'Leads from PSU3.POS to j6, PSU3.NEG to j20, FG1.OUT to h6, FG1.GND to g20, DMM1.VΩ to d3, DMM1.COM to e20, OSC1.CH1 to g6, OSC1.CH1G to i20, OSC1.CH2 to a3 and OSC1.CH2G to b22.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'PSU3.POS', b: 'R2.B' },
        { kind: 'joined', a: 'FG1.OUT', b: 'R2.B' },
        { kind: 'joined', a: 'DMM1.VΩ', b: 'R3.A' },
        { kind: 'joined', a: 'DMM1.COM', b: 'R3.B' },
        { kind: 'meterMode', instrument: 'DMM1', mode: 'vdc' },
        { kind: 'joined', a: 'OSC1.CH1', b: 'R2.B' },
        { kind: 'joined', a: 'OSC1.CH2', b: 'R3.A' },
        { kind: 'settingIs', instrument: SCOPE, key: 'ch2On', value: true },
      ],
    },
  },
  {
    id: 'sine',
    text: 'Set the generator to a sine of 0.5 V at 1 kHz and the time base to 1 ms, and read the gain and the phase. Set it to 10 kHz and the time base to 100 µs, and read the gain.',
    why: 'The gain of an integrator is 1 / (2π f R C): 1.59 at 1 kHz and ten times less at 10 kHz, and the output is a quarter of a cycle ahead of the input: the integral of a sine is a cosine.',
    done: recorded(['gain-1k', 'phase-1k', 'gain-10k']),
  },
  {
    id: 'square',
    text: 'Set the generator to a square wave of 0.5 V at 1 kHz and the time base to 1 ms, channel 2 on DC, and read the peak to peak of the output.',
    why: 'A constant input gives a ramp: the output of the integrator for a square wave is a triangle, of peak to peak V_p / (2 f R C) = 2.5 V here, less a little for the 220 kΩ.',
    done: recorded(['triangle-vpp']),
  },
  {
    id: 'dc',
    text: 'Switch the generator off, PSU3 on at 0.1 V, and read the DC output.',
    why: 'At DC the capacitor is open and the gain is −R1 / R2 = −22: 0.1 V gives −2.2 V. The input offset voltage and the bias current add a few tens of millivolts. Without R1 the capacitor would charge until the output reached a supply.',
    done: recorded(['vo-dc']),
  },
];

const solution: SolutionStep[] = [
  ...opampBuild(),
  { do: 'seat', ref: 'R1', at: 'b3' },
  { do: 'seat', ref: 'R2', at: 'i2' },
  { do: 'seat', ref: 'R3', at: 'a10' },
  { do: 'set', ref: 'R1', key: 'resistance', value: 220000 },
  { do: 'set', ref: 'R2', key: 'resistance', value: 10000 },
  { do: 'lead', from: 'c7', to: 'h2' },
  { do: 'lead', from: 'g3', to: 'f20' },
  { do: 'lead', from: 'c3', to: 'c10' },
  { do: 'lead', from: 'b14', to: 'a22' },
  { do: 'lead', from: 'C1.A', to: 'd10' },
  { do: 'lead', from: 'C1.B', to: 'd7' },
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
  ...acSettings(1000, 0.5),
  { do: 'record', task: 'gain-1k' },
  { do: 'record', task: 'phase-1k' },
  ...acSettings(10000, 0.5),
  { do: 'record', task: 'gain-10k' },
  ...acSettings(1000, 0.5, 'square'),
  { do: 'set', ref: SCOPE, key: 'ch2Coupling', value: 'dc' },
  { do: 'record', task: 'triangle-vpp' },
  { do: 'set', ref: GEN, key: 'output', value: false },
  ...psuOn('PSU3'),
  setPsu('PSU3', 0.1),
  { do: 'record', task: 'vo-dc' },
];

export const opampIntegrator: Experiment = {
  slug: 'opamp-integrator',
  title: 'Op-amp integrator',
  group: 'electronics',
  level: 3,
  minutes: 55,
  objective:
    'Build an integrator on an LM741 with a 10 kΩ input resistor, a 10 nF capacitor and a 220 kΩ resistor across it. Measure its gain and phase at 1 kHz and 10 kHz, the triangle it makes of a square wave, and its DC gain, and compare each with the closed forms of the leaky integrator.',
  theory: [
    {
      kind: 'p',
      text: 'An inverting amplifier with a capacitor for its feedback has the gain −1 / (j ω R C): it falls at 20 dB a decade and its output is 90° ahead of the input. In the time domain V_out = −(1 / R C) ∫ V_in dt: a square wave becomes a triangle, a constant input a ramp. A resistor R_f across the capacitor makes the gain −(R_f / R) / (1 + j ω R_f C): the integrator’s DC gain is finite, and it integrates only above the corner 1 / (2π R_f C) = 72 Hz.',
    },
    {
      kind: 'math',
      latex:
        'V_o(t) = -\\dfrac{1}{RC}\\int V_i\\,dt, \\quad |H| = \\dfrac{1}{2\\pi f R C}, \\quad \\Delta V_{pp} = \\dfrac{V_p}{2 f R C}, \\quad H_{leaky} = -\\dfrac{R_f/R}{1 + j\\omega R_f C}',
    },
    {
      kind: 'p',
      text: 'The practical limit is the offset. With R_f open, a DC input of 1 mV, the input offset voltage, gives a ramp of 1 mV / (R C) = 10 V a second: after a second the integrator is at its supply. That is why R_f is there, and why a practical integrator is reset or high-passed.',
    },
  ],
  requires: {
    parts: ['Op-amp LM741', 'Resistor 220 kΩ', 'Resistor 10 kΩ (2)', 'Capacitor 10 nF'],
    instruments: ['DC power supply (3)', 'Multimeter', 'Function generator', 'Oscilloscope'],
  },
  diagram: stageDiagram('opamp-integrator', 'An integrator', 'integrator'),
  reference: 'topology',
  compare: false,
  bench: {},
  start: opampStart([
    { do: 'part', type: 'resistor', ref: 'R1', x: -260, y: 130, set: { resistance: 220000 } },
    { do: 'part', type: 'resistor', ref: 'R2', x: -210, y: 130, set: { resistance: 10000 } },
    { do: 'part', type: 'resistor', ref: 'R3', x: -160, y: 130, set: { resistance: 10000 } },
    { do: 'part', type: 'capacitor', ref: 'C1', x: -110, y: 130, set: { capacitance: 1e-8 } },
  ]),
  steps,
  tasks,
  tables: [
    {
      title: 'Gain and phase of the integrator',
      columns: [
        { id: 'g1', label: 'Gain at 1 kHz' },
        { id: 'p1', label: 'Phase at 1 kHz', unit: '°' },
        { id: 'g10', label: 'Gain at 10 kHz' },
        { id: 'ratio', label: 'Ratio of the gains' },
      ],
      rows: [
        {
          label: 'Measured',
          cells: {
            g1: { kind: 'task', task: 'gain-1k' },
            p1: { kind: 'task', task: 'phase-1k' },
            g10: { kind: 'task', task: 'gain-10k' },
            ratio: {
              kind: 'formula',
              formula: "t('gain-1k') / t('gain-10k')",
              unit: '',
              digits: 3,
            },
          },
        },
        {
          label: 'Expected',
          cells: {
            g1: { kind: 'expected', task: 'gain-1k' },
            p1: { kind: 'expected', task: 'phase-1k' },
            g10: { kind: 'expected', task: 'gain-10k' },
            ratio: {
              kind: 'formula',
              formula: "e('gain-1k') / e('gain-10k')",
              unit: '',
              digits: 3,
            },
          },
        },
      ],
    },
    {
      title: 'Square wave in, triangle out',
      columns: [
        { id: 'pp', label: 'Peak to peak of the output', unit: 'V' },
        { id: 'pe', label: 'Expected', unit: 'V' },
        { id: 'ideal', label: 'Ideal integrator, V_p / (2 f R C)', unit: 'V' },
      ],
      rows: [
        {
          label: '0.5 V, 1 kHz',
          cells: {
            pp: { kind: 'task', task: 'triangle-vpp' },
            pe: { kind: 'expected', task: 'triangle-vpp' },
            ideal: {
              kind: 'formula',
              formula: "0.5 / (2 * 1000 * part('R2','resistance') * part('C1','capacitance'))",
              unit: 'V',
              digits: 3,
            },
          },
        },
      ],
    },
  ],
  expectedObservations: [
    'At 1 kHz the output is 1.59 times the input and a quarter of a cycle ahead of it; at 10 kHz it is 0.159 times: ten times the frequency, a tenth of the gain.',
    'A square wave of ±0.5 V at 1 kHz gives a triangle of 2.5 V peak to peak, rising while the input is low and falling while it is high.',
    'With a DC input of 0.1 V the output is about −2.18 V: −2.2 V from the gain of −22 and a few tens of millivolts of offset.',
  ],
  equations: [
    { label: 'Integrator', latex: 'V_o = -\\dfrac{1}{RC}\\int V_i\\,dt' },
    { label: 'Gain', latex: '|H| = 1/(2\\pi f R C)' },
    { label: 'Triangle', latex: '\\Delta V_{pp} = V_p/(2 f R C)' },
    { label: 'Leaky integrator', latex: 'H = -(R_f/R)/(1 + j\\omega R_f C)' },
  ],
  analysis: [
    {
      kind: 'p',
      text: 'The first table shows that the ratio of the gains at 1 kHz and 10 kHz is 10: the gain is inversely proportional to the frequency, which is the sign of an integrator. The second compares the triangle’s height with the ideal integrator’s: they differ by a few per cent because of the 220 kΩ, which bleeds off a little of the charge in each half cycle (the exact form is a hyperbolic tangent, which the closed form uses).',
    },
    {
      kind: 'p',
      text: 'Change R2 or C1 and the expected values follow. Remove R1 and the output walks off to a supply in a second or so: the offset has no path.',
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'Why does the output of the integrator lead the input by 90° for a sine wave?',
      answer:
        'The integral of sin ωt is −cos ωt / ω, which is sin(ωt − 90°) with a minus sign: the inversion of the amplifier turns that into sin(ωt + 90°).',
    },
    {
      id: 'q2',
      text: 'What would happen to the integrator without the 220 kΩ resistor?',
      answer:
        'Its offset voltage and bias current charge the capacitor in one direction: 80 nA into 10 nF is 8 V a second. The output reaches a supply and stays there.',
    },
    {
      id: 'q3',
      text: 'The triangle is 2.5 V peak to peak at 1 kHz. What is it at 500 Hz?',
      answer:
        'Twice as large, 5 V: the period is twice as long, and the capacitor charges for twice as long at the same current.',
    },
  ],
  solution,
};

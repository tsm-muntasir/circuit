import type { Experiment, SolutionStep, Step, Task } from '../types.ts';
import { GEN, SCOPE, transferTask, waveTask } from './acKit.ts';
import {
  acChecks,
  acSettings,
  opampBuild,
  opampStart,
  recorded,
  stageDiagram,
  supplyStep,
  within,
} from './opampKit.ts';

const MODEL = "'LM741'";
const C = "part('C1','capacitance')";
const RF = "part('R1','resistance')";
const RS = "part('R2','resistance')";

const gain = (
  id: string,
  label: string,
  quantity: 'gain' | 'phase',
  f: number,
  amplitude: number,
  tolerance: Task['tolerance'],
): Task =>
  transferTask({
    id,
    label,
    quantity,
    input: 'C1.A',
    output: 'R3.A',
    ground: 'R3.B',
    expected: `oadif('${quantity}',${MODEL},part('FG1','frequency'),${C},${RF},${RS})`,
    tolerance,
    requires: acChecks(f, amplitude),
    setup: `Set the generator to a sine of ${amplitude} V at ${f} Hz and the time base to show two periods or more.`,
  });

const tasks: Task[] = [
  gain('gain-1k', 'Gain of the differentiator at 1 kHz', 'gain', 1000, 0.1, within(0.04)),
  gain('phase-1k', 'Phase of the output against the input at 1 kHz', 'phase', 1000, 0.1, {
    absolute: 4,
  }),
  gain('gain-10k', 'Gain of the differentiator at 10 kHz', 'gain', 10000, 0.05, within(0.05)),
  gain('phase-10k', 'Phase of the output against the input at 10 kHz', 'phase', 10000, 0.05, {
    absolute: 4,
  }),
  gain(
    'gain-100k',
    'Gain at 100 kHz, where R2 has stopped the rise',
    'gain',
    100000,
    0.05,
    within(0.07),
  ),
  waveTask({
    id: 'square-vpp',
    label: 'Peak to peak of the output for a triangle wave of 0.5 V at 1 kHz',
    channel: 'ch2',
    at: 'R3.A',
    ground: 'R3.B',
    quantity: 'vpp',
    expected: `8*part('FG1','amplitude')*part('FG1','frequency')*${RF}*${C}`,
    unit: 'V',
    tolerance: within(0.06),
    requires: acChecks(1000, 0.5, 'triangle'),
    setup: 'Set the generator to a triangle wave of 0.5 V at 1 kHz and the time base to 1 ms.',
  }),
];

const steps: Step[] = [
  supplyStep,
  {
    id: 'place',
    text: 'Push R1 (10 kΩ, the feedback resistor) into b3 and R3 (10 kΩ, the load) into a10. Leave C1 (10 nF) and R2 (1 kΩ) off the board: join C1.B to R2.A and R2.B to pin 2 (j2) with leads. Join column 7 to pin 2, pin 3 to the common, pin 6 to the load and the load to the common.',
    why: 'The capacitor turns the changing input voltage into a current, I = C dV/dt, and the feedback resistor turns it into a voltage: V_out = −R_f C dV_in/dt. R2 in series with the capacitor keeps the gain from rising for ever: without it the circuit is unstable, because the capacitor and the amplifier’s own pole together turn the feedback into a positive one at high frequency.',
    hint: 'Jumpers: c7 to h2, g3 to f20, c3 to c10, b14 to a22. Leads from C1.B to R2.A and from R2.B to j2.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'partPlaced', ref: 'R1', on: 'board' },
        { kind: 'partPlaced', ref: 'R3', on: 'board' },
        { kind: 'joined', a: 'C1.B', b: 'R2.A' },
        { kind: 'joined', a: 'R2.B', b: 'U1.2' },
        { kind: 'joined', a: 'R1.A', b: 'U1.6' },
        { kind: 'joined', a: 'R1.B', b: 'U1.2' },
        { kind: 'joined', a: 'U1.3', b: 'PSU1.NEG' },
        { kind: 'joined', a: 'R3.A', b: 'U1.6' },
        { kind: 'joined', a: 'R3.B', b: 'PSU1.NEG' },
      ],
    },
  },
  {
    id: 'input',
    text: 'Join the free end of C1 to the OUT socket of the generator (a lead from C1.A to i6 and from FG1.OUT to h6) and the generator’s return to the common (g20). Join channel 1 of the scope to the input (g6) and channel 2 to the output (a3), clips on i20 and b22, and switch channel 2 on.',
    why: 'The scope shows the input and the output together, so that the gain and the phase can be read from one screen.',
    hint: 'Leads from C1.A to i6, FG1.OUT to h6, FG1.GND to g20, OSC1.CH1 to g6, OSC1.CH1G to i20, OSC1.CH2 to a3 and OSC1.CH2G to b22.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'FG1.OUT', b: 'C1.A' },
        { kind: 'joined', a: 'OSC1.CH1', b: 'C1.A' },
        { kind: 'joined', a: 'OSC1.CH2', b: 'R3.A' },
        { kind: 'settingIs', instrument: SCOPE, key: 'ch2On', value: true },
      ],
    },
  },
  {
    id: 'sine',
    text: 'Set the generator to a sine of 0.1 V at 1 kHz and the time base to 1 ms, and read the gain and the phase. Then 0.05 V at 10 kHz and 100 µs, and read both again.',
    why: 'The gain of a differentiator is 2π f R_f C: 0.63 at 1 kHz and ten times that at 10 kHz, with the output a quarter of a cycle behind the input (the derivative of a sine is a cosine). R2 and C together make a corner at 16 kHz, so at 10 kHz the gain is already less than ten times that at 1 kHz, and the phase has moved on from −90°.',
    done: recorded(['gain-1k', 'phase-1k', 'gain-10k', 'phase-10k']),
  },
  {
    id: 'high',
    text: 'Set the generator to a sine of 0.05 V at 100 kHz and the time base to 10 µs, and read the gain.',
    why: 'Above 16 kHz the series resistor dominates the input impedance and the gain levels off towards R_f / R_2 = 10, and the amplifier’s own bandwidth (GBW / 11 = 90 kHz) takes a quarter of it at 100 kHz. The differentiator stops differentiating, which is also what keeps it stable.',
    done: recorded(['gain-100k']),
  },
  {
    id: 'triangle',
    text: 'Set the generator to a triangle wave of 0.5 V at 1 kHz and the time base to 1 ms, and read the peak to peak of the output.',
    why: 'A triangle wave rises and falls at a constant rate, 4 V_p f = 2000 V/s, so its derivative is a square wave of ±R_f C × 2000 V/s = ±0.2 V.',
    done: recorded(['square-vpp']),
  },
];

const solution: SolutionStep[] = [
  ...opampBuild(),
  { do: 'seat', ref: 'R1', at: 'b3' },
  { do: 'seat', ref: 'R3', at: 'a10' },
  { do: 'lead', from: 'c7', to: 'h2' },
  { do: 'lead', from: 'g3', to: 'f20' },
  { do: 'lead', from: 'c3', to: 'c10' },
  { do: 'lead', from: 'b14', to: 'a22' },
  { do: 'lead', from: 'C1.B', to: 'R2.A' },
  { do: 'lead', from: 'R2.B', to: 'j2' },
  { do: 'lead', from: 'C1.A', to: 'i6' },
  { do: 'lead', from: `${GEN}.OUT`, to: 'h6' },
  { do: 'lead', from: `${GEN}.GND`, to: 'g20' },
  { do: 'lead', from: `${SCOPE}.CH1`, to: 'g6' },
  { do: 'lead', from: `${SCOPE}.CH1G`, to: 'i20' },
  { do: 'lead', from: `${SCOPE}.CH2`, to: 'a3' },
  { do: 'lead', from: `${SCOPE}.CH2G`, to: 'b22' },
  { do: 'set', ref: SCOPE, key: 'ch2On', value: true },
  ...acSettings(1000, 0.1),
  { do: 'record', task: 'gain-1k' },
  { do: 'record', task: 'phase-1k' },
  ...acSettings(10000, 0.05),
  { do: 'record', task: 'gain-10k' },
  { do: 'record', task: 'phase-10k' },
  ...acSettings(100000, 0.05),
  { do: 'record', task: 'gain-100k' },
  ...acSettings(1000, 0.5, 'triangle'),
  { do: 'record', task: 'square-vpp' },
];

export const opampDifferentiator: Experiment = {
  slug: 'opamp-differentiator',
  title: 'Op-amp differentiator',
  group: 'electronics',
  level: 3,
  minutes: 55,
  objective:
    'Build a differentiator on an LM741 with a 10 nF capacitor, a 1 kΩ series resistor and a 10 kΩ feedback resistor. Measure its gain and phase at 1 kHz and 10 kHz, its gain at 100 kHz where the series resistor takes over, and the square wave it makes of a triangle wave, and compare each with the closed forms.',
  theory: [
    {
      kind: 'p',
      text: 'An inverting amplifier whose input resistor is a capacitor has the gain −j ω R_f C: it rises at 20 dB a decade, and its output is the derivative of its input, V_out = −R_f C dV_in / dt. A triangle wave becomes a square wave, a sine a cosine. A resistor R_s in series with the capacitor limits the gain to R_f / R_s above 1 / (2π R_s C) = 16 kHz.',
    },
    {
      kind: 'math',
      latex:
        'V_o = -R_f C \\dfrac{dV_i}{dt}, \\quad H = -\\dfrac{j\\omega R_f C}{1 + j\\omega R_s C}, \\quad \\Delta V_{pp} = 8 V_p f R_f C',
    },
    {
      kind: 'p',
      text: 'The pure differentiator is unstable. Its feedback factor falls at 20 dB a decade from 1 / (2π R_f C) = 1.6 kHz, the amplifier’s open-loop gain falls at 20 dB a decade from 5 Hz, and the two lines meet at 40 kHz with a closing slope of 40 dB a decade: the loop has no phase margin and the output rings. With R_s the noise gain stops rising at 16 kHz, the lines cross at 90 kHz with a slope difference of 20 dB a decade, and the margin is about 45°.',
    },
  ],
  requires: {
    parts: ['Op-amp LM741', 'Resistor 10 kΩ (2)', 'Resistor 1 kΩ', 'Capacitor 10 nF'],
    instruments: ['DC power supply (2)', 'Function generator', 'Oscilloscope'],
  },
  diagram: stageDiagram('opamp-differentiator', 'A differentiator', 'differentiator'),
  reference: 'topology',
  compare: false,
  bench: {},
  start: opampStart([
    { do: 'part', type: 'resistor', ref: 'R1', x: -260, y: 130, set: { resistance: 10000 } },
    { do: 'part', type: 'resistor', ref: 'R2', x: -210, y: 130, set: { resistance: 1000 } },
    { do: 'part', type: 'resistor', ref: 'R3', x: -160, y: 130, set: { resistance: 10000 } },
    { do: 'part', type: 'capacitor', ref: 'C1', x: -110, y: 130, set: { capacitance: 1e-8 } },
  ]),
  steps,
  tasks,
  tables: [
    {
      title: 'Gain and phase of the differentiator',
      columns: [
        { id: 'g1', label: 'Gain at 1 kHz' },
        { id: 'p1', label: 'Phase at 1 kHz', unit: '°' },
        { id: 'g10', label: 'Gain at 10 kHz' },
        { id: 'p10', label: 'Phase at 10 kHz', unit: '°' },
        { id: 'g100', label: 'Gain at 100 kHz' },
      ],
      rows: [
        {
          label: 'Measured',
          cells: {
            g1: { kind: 'task', task: 'gain-1k' },
            p1: { kind: 'task', task: 'phase-1k' },
            g10: { kind: 'task', task: 'gain-10k' },
            p10: { kind: 'task', task: 'phase-10k' },
            g100: { kind: 'task', task: 'gain-100k' },
          },
        },
        {
          label: 'Expected',
          cells: {
            g1: { kind: 'expected', task: 'gain-1k' },
            p1: { kind: 'expected', task: 'phase-1k' },
            g10: { kind: 'expected', task: 'gain-10k' },
            p10: { kind: 'expected', task: 'phase-10k' },
            g100: { kind: 'expected', task: 'gain-100k' },
          },
        },
        {
          label: 'Ideal, 2π f R_f C',
          cells: {
            g1: {
              kind: 'formula',
              formula: `2 * 3.14159265 * 1000 * ${RF} * ${C}`,
              unit: '',
              digits: 3,
            },
            g10: {
              kind: 'formula',
              formula: `2 * 3.14159265 * 10000 * ${RF} * ${C}`,
              unit: '',
              digits: 3,
            },
            g100: {
              kind: 'formula',
              formula: `2 * 3.14159265 * 100000 * ${RF} * ${C}`,
              unit: '',
              digits: 3,
            },
          },
        },
      ],
    },
  ],
  expectedObservations: [
    'At 1 kHz the gain is 0.63 and the output is a quarter of a cycle behind the input: the circuit differentiates.',
    'At 10 kHz the gain is 5.6, not the 6.3 of an ideal differentiator, and the phase is −124°, not −90°: the series resistor is taking over.',
    'At 100 kHz the gain is 7.2, below the 63 of an ideal differentiator and the R_f / R_s = 10 of the series resistor alone: the gain no longer rises with the frequency, and the amplifier’s bandwidth takes the rest.',
    'A triangle wave of 0.5 V at 1 kHz gives a square wave of about 0.4 V peak to peak.',
  ],
  equations: [
    { label: 'Differentiator', latex: 'V_o = -R_f C\\,dV_i/dt' },
    { label: 'With R_s', latex: 'H = -j\\omega R_f C/(1 + j\\omega R_s C)' },
    { label: 'Triangle to square', latex: '\\Delta V_{pp} = 8 V_p f R_f C' },
  ],
  analysis: [
    {
      kind: 'p',
      text: 'Compare the measured gains with the ideal line in the table: they agree at 1 kHz and fall behind as the frequency rises, by the factor that the series resistor gives, 1 / sqrt(1 + (2π f R_s C)²), and at 100 kHz by the amplifier’s bandwidth as well. Change R2 and watch the corner move: a smaller resistor lets the differentiator work to a higher frequency and leaves less margin against ringing.',
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'Why does a differentiator amplify noise more than a signal?',
      answer:
        'Its gain rises with the frequency, and noise has components at all of them. The series resistor stops the rise at R_f / R_s.',
    },
    {
      id: 'q2',
      text: 'What is the output for a triangle wave of 0.5 V at 2 kHz?',
      answer:
        'A square wave of twice the height, 0.8 V peak to peak: the slope of the triangle is twice as steep.',
    },
    {
      id: 'q3',
      text: 'Why is the differentiator a less common circuit than the integrator?',
      answer:
        'It is unstable without a series resistor and it amplifies noise. The integrator does the opposite: its gain falls with the frequency.',
    },
  ],
  solution,
};

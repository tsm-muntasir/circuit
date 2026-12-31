import { Sketch } from '../sketch.ts';
import type { Check, Experiment, Step, Task } from '../types.ts';
import {
  GEN,
  METER,
  SCOPE,
  generatorAt,
  generatorShape,
  setGenerator,
  setScope,
  timeBase,
  waveTask,
} from './acKit.ts';

const R = 1000;
/** The resistance the generator drives: the 1 kohm, with the scope's 1 megohm and the meter's 10 megohm across it. */
const LOAD = `par(${R},1e6,1e7)`;
/** The open-circuit peak is 2 V; the 50 ohm output resistance and the load divide it. */
const PEAK = `2*${LOAD}/(${LOAD}+50)`;

const diagram = (() => {
  const s = new Sketch('ac-voltage', 'AC voltage measurement');
  s.part('v1', 'ac_voltage', { x: 100, y: 200 }, { amplitude: 2, frequency: 1000 }, 90);
  s.part('r1', 'resistor', { x: 300, y: 200 }, { resistance: R }, 90);
  s.part('g1', 'ground', { x: 100, y: 320 });
  s.part('g2', 'ground', { x: 300, y: 320 });
  s.wire(s.t('v1', 'P'), s.t('r1', 'A'), [
    { x: 100, y: 120 },
    { x: 300, y: 120 },
  ]);
  s.wire(s.t('v1', 'N'), s.t('g1', 'G'));
  s.wire(s.t('r1', 'B'), s.t('g2', 'G'));
  return s.doc;
})();

const common = (f: number): Check[] => [
  generatorAt(f),
  { kind: 'setting', instrument: GEN, key: 'amplitude', within: [1.99, 2.01] },
  timeBase(f),
];
const wave = (shape: string, f = 1000): Check[] => [generatorShape(shape), ...common(f)];

const probe = { channel: 'ch1', at: 'R1.A', ground: 'R1.B' } as const;
const setup = (shape: string) =>
  `Set the generator to a ${shape} wave of 2 V and 1 kHz, and the time base to 1 ms a division.`;

const tasks: Task[] = [
  waveTask({
    id: 'peak-sine',
    label: 'Peak of the sine wave',
    ...probe,
    quantity: 'peak',
    expected: PEAK,
    unit: 'V',
    tolerance: { relative: 0.03 },
    requires: wave('sine'),
    setup: setup('sine'),
  }),
  waveTask({
    id: 'vpp-sine',
    label: 'Peak-to-peak of the sine wave',
    ...probe,
    quantity: 'vpp',
    expected: `2*${PEAK}`,
    unit: 'V',
    tolerance: { relative: 0.03 },
    requires: wave('sine'),
    setup: setup('sine'),
  }),
  waveTask({
    id: 'frequency',
    label: 'Frequency of the sine wave',
    ...probe,
    quantity: 'frequency',
    expected: '1000',
    unit: 'Hz',
    tolerance: { relative: 0.01 },
    requires: wave('sine'),
    setup: setup('sine'),
  }),
  waveTask({
    id: 'period',
    label: 'Period of the sine wave',
    ...probe,
    quantity: 'period',
    expected: '1/1000',
    unit: 's',
    tolerance: { relative: 0.01 },
    requires: wave('sine'),
    setup: setup('sine'),
  }),
  waveTask({
    id: 'rms-sine',
    label: 'RMS of the sine wave, by the scope',
    ...probe,
    quantity: 'rms',
    expected: `wave('sine','rms',${PEAK})`,
    unit: 'V',
    tolerance: { relative: 0.03 },
    requires: wave('sine'),
    setup: setup('sine'),
  }),
  {
    id: 'rms-dmm',
    label: 'RMS of the sine wave, by the multimeter',
    instrument: METER,
    measure: { kind: 'acVoltage', plus: 'R1.A', minus: 'R1.B' },
    expected: `wave('sine','rms',${PEAK})`,
    unit: 'V',
    tolerance: { relative: 0.03 },
    setup: setup('sine'),
    requires: wave('sine'),
  },
  waveTask({
    id: 'peak-square',
    label: 'Peak of the square wave',
    ...probe,
    quantity: 'peak',
    expected: PEAK,
    unit: 'V',
    tolerance: { relative: 0.03 },
    requires: wave('square'),
    setup: setup('square'),
  }),
  waveTask({
    id: 'rms-square',
    label: 'RMS of the square wave',
    ...probe,
    quantity: 'rms',
    expected: `wave('square','rms',${PEAK})`,
    unit: 'V',
    tolerance: { relative: 0.03 },
    requires: wave('square'),
    setup: setup('square'),
  }),
  waveTask({
    id: 'peak-triangle',
    label: 'Peak of the triangle wave',
    ...probe,
    quantity: 'peak',
    expected: PEAK,
    unit: 'V',
    tolerance: { relative: 0.03 },
    requires: wave('triangle'),
    setup: setup('triangle'),
  }),
  waveTask({
    id: 'rms-triangle',
    label: 'RMS of the triangle wave',
    ...probe,
    quantity: 'rms',
    expected: `wave('triangle','rms',${PEAK})`,
    unit: 'V',
    tolerance: { relative: 0.03 },
    requires: wave('triangle'),
    setup: setup('triangle'),
  }),
];

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push R1 into the breadboard.',
    why: 'The resistor is the load that the generator drives, so that the waveform has something to be measured across.',
    hint: 'Choose R1 in the Objects list and type e1 in the hole field: its other lead goes to column 5.',
    done: { kind: 'partPlaced', ref: 'R1', on: 'board' },
  },
  {
    id: 'generator',
    text: 'Join the OUT socket of the generator to the top of R1, with a lead to column 1.',
    why: 'The generator has a 50 ohm output resistance, so what it puts across R1 is a little under what it is set to.',
    hint: 'In the Connections tab add a lead from FG1.OUT to a1.',
    done: { kind: 'joined', a: 'FG1.OUT', b: 'R1.A' },
  },
  {
    id: 'scope',
    text: 'Put the probe of channel 1 on the top of R1 and its clip on the bottom of R1.',
    why: 'The clip of a scope is on the chassis. It has to be on the point the circuit is measured from, or it measures from somewhere else.',
    hint: 'Add leads from OSC1.CH1 to b1 and from OSC1.CH1G to b5.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'OSC1.CH1', b: 'R1.A' },
        { kind: 'joined', a: 'OSC1.CH1G', b: 'R1.B' },
      ],
    },
  },
  {
    id: 'meter',
    text: 'Put the multimeter across R1 as well, and turn it to AC volts.',
    why: 'A multimeter on AC volts reads the RMS value, a number that the scope can be asked for too, so the two can be compared.',
    hint: 'Leads from DMM1.VΩ to c1 and DMM1.COM to c5, then the function AC volts.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'DMM1.VΩ', b: 'R1.A' },
        { kind: 'joined', a: 'DMM1.COM', b: 'R1.B' },
        { kind: 'meterMode', instrument: METER, mode: 'vac' },
      ],
    },
  },
  {
    id: 'on',
    text: 'Switch the generator output on, and set a sine wave of 1 kHz and 2 V.',
    why: 'The amplitude of a generator is a peak, not an RMS and not a peak to peak: 2 V is a wave that goes from -2 V to +2 V.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'settingIs', instrument: GEN, key: 'output', value: true },
        generatorAt(1000),
        { kind: 'setting', instrument: GEN, key: 'amplitude', within: [1.99, 2.01] },
      ],
    },
  },
  {
    id: 'timebase',
    text: 'Set the time base to 1 ms a division, so that ten periods are on the screen.',
    why: 'A scope measures what is on its screen. With too few periods it cannot find the frequency, and with too many it has too few samples of each to find the peak.',
    done: timeBase(1000),
  },
  {
    id: 'sine',
    text: 'Read the sine wave: its peak, peak to peak, frequency, period and RMS on the scope, and its RMS on the multimeter.',
    why: 'For a sine wave the RMS is the peak over the square root of two. If the readings do not say so, something is not what it seems.',
    done: {
      kind: 'all',
      checks: ['peak-sine', 'vpp-sine', 'frequency', 'period', 'rms-sine', 'rms-dmm'].map(
        (task) => ({ kind: 'recorded', task }) as const,
      ),
    },
  },
  {
    id: 'square',
    text: 'Change the wave to a square wave, and read its peak and its RMS.',
    why: 'A square wave spends all its time at its peak, so its RMS is its peak. A sine wave has the same heating effect as a square wave that is 0.707 as high.',
    done: {
      kind: 'all',
      checks: ['peak-square', 'rms-square'].map((task) => ({ kind: 'recorded', task }) as const),
    },
  },
  {
    id: 'triangle',
    text: 'Change the wave to a triangle wave, and read its peak and its RMS.',
    why: 'A triangle wave is at its peak only for an instant. Its RMS is its peak over the square root of three.',
    done: {
      kind: 'all',
      checks: ['peak-triangle', 'rms-triangle'].map(
        (task) => ({ kind: 'recorded', task }) as const,
      ),
    },
  },
];

export const acVoltageMeasurement: Experiment = {
  slug: 'ac-voltage-measurement',
  title: 'Measuring an AC voltage',
  group: 'ac',
  level: 1,
  minutes: 30,
  objective:
    'Measure the peak, peak-to-peak, RMS, frequency and period of sine, square and triangle waves with an oscilloscope and a multimeter, and show that the RMS of each is its peak divided by its own factor.',
  theory: [
    {
      kind: 'p',
      text: 'An alternating voltage changes with time and reverses direction. A sine wave is v = V_p sin(2πft). Its peak V_p is the greatest value, its peak-to-peak value V_pp is twice that, and its period T = 1/f is the time of one cycle. The angular frequency ω = 2πf is the same in radians a second.',
    },
    {
      kind: 'math',
      latex:
        'v(t) = V_p \\sin(\\omega t), \\quad \\omega = 2\\pi f, \\quad T = \\dfrac{1}{f}, \\quad V_{pp} = 2V_p',
    },
    {
      kind: 'p',
      text: 'The RMS value is the DC voltage that heats a resistor as much. It is the square root of the mean of the square of the wave. A multimeter on AC volts reads the RMS of the AC part of what it is across.',
    },
    {
      kind: 'math',
      latex:
        'V_{rms} = \\sqrt{\\dfrac{1}{T}\\int_0^T v^2\\,dt}, \\quad V_{rms,\\ sine} = \\dfrac{V_p}{\\sqrt{2}}, \\quad V_{rms,\\ square} = V_p, \\quad V_{rms,\\ triangle} = \\dfrac{V_p}{\\sqrt{3}}',
    },
    {
      kind: 'p',
      text: 'The generator has an output resistance of 50 Ω. With R₁ of 1 kΩ across it the peak is 2 × 1000 / 1050, a little under the 2 V it is set to; the 1 MΩ of the scope and the 10 MΩ of the meter across R₁ change that by one part in a thousand.',
    },
  ],
  requires: {
    parts: ['Resistor 1 kΩ'],
    instruments: ['Function generator', 'Oscilloscope', 'Digital multimeter'],
  },
  diagram,
  reference: 'topology',
  bench: { V1: GEN },
  start: [
    { do: 'instrument', type: 'fgen', ref: GEN },
    { do: 'instrument', type: 'scope', ref: SCOPE },
    { do: 'instrument', type: 'dmm', ref: METER, x: -150 },
    { do: 'part', type: 'resistor', ref: 'R1', x: -300, y: 130, set: { resistance: R } },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'Waveform measurements',
      columns: [
        { id: 'peak', label: 'Peak', unit: 'V' },
        { id: 'rms', label: 'RMS', unit: 'V' },
        { id: 'expected', label: 'RMS expected', unit: 'V' },
        { id: 'crest', label: 'Peak over RMS' },
      ],
      rows: [
        {
          label: 'Sine',
          cells: {
            peak: { kind: 'task', task: 'peak-sine' },
            rms: { kind: 'task', task: 'rms-sine' },
            expected: { kind: 'expected', task: 'rms-sine' },
            crest: { kind: 'formula', formula: 'peak / rms', unit: '', digits: 4 },
          },
        },
        {
          label: 'Square',
          cells: {
            peak: { kind: 'task', task: 'peak-square' },
            rms: { kind: 'task', task: 'rms-square' },
            expected: { kind: 'expected', task: 'rms-square' },
            crest: { kind: 'formula', formula: 'peak / rms', unit: '', digits: 4 },
          },
        },
        {
          label: 'Triangle',
          cells: {
            peak: { kind: 'task', task: 'peak-triangle' },
            rms: { kind: 'task', task: 'rms-triangle' },
            expected: { kind: 'expected', task: 'rms-triangle' },
            crest: { kind: 'formula', formula: 'peak / rms', unit: '', digits: 4 },
          },
        },
      ],
    },
    {
      title: 'The sine wave, by the scope and by the meter',
      columns: [
        { id: 'scope', label: 'RMS by the scope', unit: 'V' },
        { id: 'meter', label: 'RMS by the meter', unit: 'V' },
        { id: 'fromPeak', label: 'Peak over square root of 2', unit: 'V' },
        { id: 'period', label: 'Period', unit: 's' },
        { id: 'omega', label: 'Angular frequency', unit: 'rad/s' },
      ],
      rows: [
        {
          label: 'Sine, 1 kHz',
          cells: {
            scope: { kind: 'task', task: 'rms-sine' },
            meter: { kind: 'task', task: 'rms-dmm' },
            fromPeak: { kind: 'formula', formula: "t('peak-sine') / sqrt(2)", unit: 'V' },
            period: { kind: 'task', task: 'period' },
            omega: {
              kind: 'formula',
              formula: "2 * 3.14159265 * t('frequency')",
              unit: '',
              digits: 5,
            },
          },
        },
      ],
    },
  ],
  expectedObservations: [
    'The sine wave has a peak a little under 2 V (1.9 V, because the 50 Ω of the generator is in series with the 1 kΩ) and a peak to peak of 3.8 V.',
    'Ten cycles are on the screen at 1 ms a division, and the frequency reads 1 kHz and the period 1 ms.',
    'The RMS of the sine wave is its peak over 1.414: 1.35 V, by the scope and by the meter, which agree to a few percent.',
    'The square wave has an RMS equal to its peak, 1.9 V. The triangle wave has an RMS of 1.1 V: its peak over 1.732.',
    'The ratio of peak to RMS (the crest factor) is 1.414 for the sine, 1 for the square and 1.732 for the triangle.',
  ],
  equations: [
    { label: 'Sine wave', latex: 'v = V_p \\sin(2\\pi f t)' },
    { label: 'Period', latex: 'T = 1 / f' },
    { label: 'RMS of a sine wave', latex: 'V_{rms} = V_p / \\sqrt{2}' },
    { label: 'RMS of a triangle wave', latex: 'V_{rms} = V_p / \\sqrt{3}' },
    { label: "Peak with the generator's 50 ohm", latex: 'V_p = V_{set}\\,\\dfrac{R}{R + 50}' },
  ],
  analysis: [
    {
      kind: 'p',
      text: 'Divide each peak by its RMS in the first table. The ratio, the crest factor, is a number that belongs to the shape of the wave and not to its size: 1.414 for a sine, 1 for a square and 1.732 for a triangle. Then divide the peak of the sine wave by the square root of two and compare it with the two RMS readings. If the multimeter and the scope disagree by more than a few percent, look at the frequency: a multimeter reads true RMS only inside the band it is built for (here 40 Hz to 1 kHz).',
    },
    {
      kind: 'p',
      text: 'Compare the peak you measured with the 2 V the generator was set to. The difference is the voltage lost across its 50 Ω output resistance, the share 50 / (50 + 1000). With a load of 50 Ω it would have been half.',
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'A sine wave on the screen goes from -3 V to +3 V. What are its peak, its peak-to-peak value and its RMS value?',
      answer: 'The peak is 3 V and the peak-to-peak value 6 V. The RMS is 3 / √2 = 2.12 V.',
    },
    {
      id: 'q2',
      text: 'Why does a multimeter on DC volts read about zero across the generator, and on AC volts about 1.35 V?',
      answer:
        'A DC meter reads the mean of the wave, which is zero for a wave that is as much below zero as above it. An AC meter reads the RMS of the AC part, which is not zero.',
    },
    {
      id: 'q3',
      text: 'The multimeter is set to AC volts across a 1 V peak square wave and reads 1.00 V, and across a 1 V peak sine wave and reads 0.707 V. Is it measuring the peak?',
      answer:
        'No. It reads the RMS, a true RMS in this case. The same meter reading 0.9 V on a square wave would be an average-responding meter calibrated for sine waves.',
    },
    {
      id: 'q4',
      text: 'What time base would show the period of a 20 kHz signal best, and why not the 1 ms a division used here?',
      answer:
        'A period is 50 µs, so about 20 µs a division puts four periods on the screen with plenty of samples in each. At 1 ms a division there are 200 periods on the screen and about two samples in each, so the peak and the shape are lost.',
    },
  ],
  solution: [
    { do: 'seat', ref: 'R1', at: 'e1' },
    { do: 'lead', from: `${GEN}.OUT`, to: 'a1' },
    { do: 'lead', from: `${SCOPE}.CH1`, to: 'b1' },
    { do: 'lead', from: `${SCOPE}.CH1G`, to: 'b5' },
    { do: 'lead', from: `${METER}.VΩ`, to: 'c1' },
    { do: 'lead', from: `${METER}.COM`, to: 'c5' },
    { do: 'set', ref: METER, key: 'mode', value: 'vac' },
    { do: 'set', ref: GEN, key: 'output', value: true },
    ...setGenerator({ shape: 'sine', frequency: 1000, amplitude: 2 }),
    setScope('timeDiv', 1e-3),
    { do: 'record', task: 'peak-sine' },
    { do: 'record', task: 'vpp-sine' },
    { do: 'record', task: 'frequency' },
    { do: 'record', task: 'period' },
    { do: 'record', task: 'rms-sine' },
    { do: 'record', task: 'rms-dmm' },
    ...setGenerator({ shape: 'square' }),
    { do: 'record', task: 'peak-square' },
    { do: 'record', task: 'rms-square' },
    ...setGenerator({ shape: 'triangle' }),
    { do: 'record', task: 'peak-triangle' },
    { do: 'record', task: 'rms-triangle' },
  ],
};

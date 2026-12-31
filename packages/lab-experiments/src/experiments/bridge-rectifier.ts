import type { Experiment, SolutionStep, Step, Task } from '../types.ts';
import { MAINS, METER, SCOPE, coupling, setScope } from './acKit.ts';
import {
  DIODE_DROP,
  MAINS_TIME_BASE,
  SECONDARY_PEAK,
  TRANSFORMER_NAMES,
  mainsLeads,
  mainsStart,
  mainsStep,
  mainsTimeBase,
  outputTasks,
  readOutputSolution,
  readOutputSteps,
  transformerSketch,
  transformerStart,
} from './rectKit.ts';
import { waveTask } from './acKit.ts';

const LOAD = 1000;
const METER2 = 'DMM2';

/**
 * The bridge in the diagram is four diodes, which on the bench are the four diodes inside one bridge rectifier part: D1 and D2
 * from the two ends of the secondary to the plus, D3 and D4 from the minus to the two ends.
 */
const diagram = (() => {
  const s = transformerSketch('bridge', 'Bridge rectifier');
  const diode = { saturationCurrent: 7.69e-8, emissionCoefficient: 1.45 };
  s.part(
    'k1',
    'coupled_inductors',
    { x: 260, y: 200 },
    { inductance1: 20, inductance2: 0.0543, coupling: 0.995 },
    0,
  );
  s.part('d1', 'diode', { x: 440, y: 100 }, diode, 0);
  s.part('d2', 'diode', { x: 560, y: 100 }, diode, 180);
  s.part('d3', 'diode', { x: 440, y: 300 }, diode, 180);
  s.part('d4', 'diode', { x: 560, y: 300 }, diode, 0);
  s.part('r1', 'resistor', { x: 700, y: 200 }, { resistance: LOAD }, 90);
  s.part('g1', 'ground', { x: 500, y: 380 });
  // The source and the primary.
  s.wire(s.t('v1', 'P'), s.t('k1', 'A1'), [
    { x: 100, y: 120 },
    { x: 200, y: 120 },
  ]);
  s.wire(s.t('v1', 'N'), s.t('k1', 'B1'), [
    { x: 100, y: 280 },
    { x: 200, y: 280 },
  ]);
  // One end of the secondary to the anode of D1 and the cathode of D3, the other to the anode of D2 and the cathode of D4.
  s.wire(s.t('k1', 'A2'), s.t('d1', 'A'), [
    { x: 360, y: 160 },
    { x: 360, y: 100 },
  ]);
  s.wire(s.t('k1', 'A2'), s.t('d3', 'K'), [
    { x: 360, y: 160 },
    { x: 360, y: 300 },
  ]);
  s.wire(s.t('k1', 'B2'), s.t('d4', 'K'), [
    { x: 640, y: 240 },
    { x: 640, y: 300 },
  ]);
  s.wire(s.t('k1', 'B2'), s.t('d2', 'A'), [
    { x: 640, y: 240 },
    { x: 640, y: 100 },
  ]);
  // The plus: the cathodes of D1 and D2, to the load.
  s.wire(s.t('d1', 'K'), s.t('d2', 'K'));
  s.wire(s.t('d1', 'K'), s.t('r1', 'A'), [
    { x: 500, y: 100 },
    { x: 500, y: 60 },
    { x: 700, y: 60 },
  ]);
  // The minus: the anodes of D3 and D4, to the load and the ground.
  s.wire(s.t('d3', 'A'), s.t('d4', 'A'));
  s.wire(s.t('d3', 'A'), s.t('g1', 'G'), [{ x: 480, y: 380 }]);
  s.wire(s.t('r1', 'B'), s.t('g1', 'G'), [{ x: 700, y: 380 }]);
  return s.doc;
})();

const dc = [coupling('ch1', 'dc'), mainsTimeBase()];

const tasks: Task[] = [
  {
    id: 'sec-rms',
    label: 'RMS voltage of the secondary of the transformer (multimeter 2, AC volts)',
    instrument: METER2,
    measure: { kind: 'acVoltage', plus: 'T1.S1', minus: 'T1.S2' },
    expected: `${SECONDARY_PEAK} / sqrt(2)`,
    unit: 'V',
    tolerance: { relative: 0.03 },
    requires: [{ kind: 'meterMode', instrument: METER2, mode: 'vac' }],
    setup: 'Set multimeter 2 to AC volts.',
  },
  ...outputTasks('bridge', 'R1.A', 'R1.B', 'ch1', 100, SECONDARY_PEAK, 0.04),
  {
    id: 'out-meter',
    label: 'DC value of the output on the multimeter (DC volts)',
    instrument: METER,
    measure: { kind: 'voltage', plus: 'R1.A', minus: 'R1.B' },
    expected: `rect('bridge','dc',${SECONDARY_PEAK},${DIODE_DROP})`,
    unit: 'V',
    tolerance: { relative: 0.05 },
    requires: [{ kind: 'meterMode', instrument: METER, mode: 'vdc' }],
    setup: 'Set multimeter 1 to DC volts.',
  },
  waveTask({
    id: 'piv',
    label: 'Peak inverse voltage of a diode (channel 2 on AC1, against the minus)',
    channel: 'ch2',
    at: 'BR1.AC1',
    ground: 'R1.B',
    quantity: 'max',
    expected: `rect('bridge','piv',${SECONDARY_PEAK},${DIODE_DROP})`,
    unit: 'V',
    tolerance: { relative: 0.04 },
    requires: [coupling('ch2', 'dc'), mainsTimeBase()],
    setup: 'Set the time base to 10 ms a division and channel 2 to DC coupling.',
  }),
];

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push the bridge rectifier BR1 into the breadboard with its pins in columns 1 to 4 (AC, +, AC, −), and R1 from column 2 to column 6. Join column 4 to column 6 with a jumper.',
    why: 'The bridge rectifier is four diodes in one package: two pins for the AC input, one for the plus of the output and one for the minus. The load goes between the plus and the minus: R1 from the plus (column 2), and the jumper brings the minus (column 4) to its other end.',
    hint: 'Type e1 for BR1 and d2 for R1 in their hole fields, and add a lead from a4 to a6.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'partPlaced', ref: 'BR1', on: 'board' },
        { kind: 'partPlaced', ref: 'R1', on: 'board' },
        { kind: 'joined', a: 'BR1.-', b: 'R1.B' },
        { kind: 'joined', a: 'BR1.+', b: 'R1.A' },
      ],
    },
  },
  {
    id: 'secondary',
    text: 'Join the two ends of the secondary of the transformer to the two AC pins of the bridge: S1 to column 1 and S2 to column 3.',
    why: 'The bridge works whichever way the AC is joined: it finds the plus and the minus of the output for each half cycle. Nothing of the secondary is joined to the output, so the secondary is not at the ground of the output at all.',
    hint: 'Leads from T1.S1 to a1 and from T1.S2 to a3.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'T1.S1', b: 'BR1.AC1' },
        { kind: 'joined', a: 'T1.S2', b: 'BR1.AC2' },
      ],
    },
  },
  {
    id: 'scope',
    text: 'Put the probe of channel 1 on the plus of the output (column 2) and the probe of channel 2 on the first AC pin (column 1). Put both clips on the minus (column 4), and switch channel 2 on.',
    why: 'The scope has one ground for both channels, and the output of the bridge is what it is measured against. Channel 1 shows the output. Channel 2 shows the first AC pin as the minus sees it: the other diodes put it at the peak, less a drop, while its own diode is off.',
    hint: 'Leads from OSC1.CH1 to b2, OSC1.CH2 to b1, OSC1.CH1G to b4 and OSC1.CH2G to c4.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'OSC1.CH1', b: 'R1.A' },
        { kind: 'joined', a: 'OSC1.CH2', b: 'BR1.AC1' },
        { kind: 'joined', a: 'OSC1.CH1G', b: 'R1.B' },
        { kind: 'joined', a: 'OSC1.CH2G', b: 'R1.B' },
        { kind: 'settingIs', instrument: SCOPE, key: 'ch2On', value: true },
      ],
    },
  },
  {
    id: 'meters',
    text: 'Join multimeter 1 across the load (VΩ to column 2, COM to column 6) on DC volts, and multimeter 2 across the secondary (VΩ to S1, COM to S2) on AC volts.',
    why: 'A multimeter on DC volts reads the mean of the output, and on AC volts the RMS value of the secondary. Both are readings the scope can check.',
    hint: 'Leads from DMM1.VΩ to c2 and DMM1.COM to c6, and from DMM2.VΩ to T1.S1 and DMM2.COM to T1.S2.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'DMM1.VΩ', b: 'R1.A' },
        { kind: 'joined', a: 'DMM1.COM', b: 'R1.B' },
        { kind: 'meterMode', instrument: METER, mode: 'vdc' },
        { kind: 'joined', a: 'DMM2.VΩ', b: 'T1.S1' },
        { kind: 'joined', a: 'DMM2.COM', b: 'T1.S2' },
        { kind: 'meterMode', instrument: METER2, mode: 'vac' },
      ],
    },
  },
  mainsStep,
  {
    id: 'timebase',
    text: 'Set the time base to 10 ms a division, so that five cycles of the 50 Hz supply are on the screen.',
    why: 'The scope needs several whole cycles to find a mean, an RMS and a frequency, and at least forty samples in each.',
    done: mainsTimeBase(),
  },
  {
    id: 'secondary-read',
    text: 'Read the RMS voltage of the secondary on multimeter 2, and the DC value of the output on multimeter 1.',
    why: 'The RMS value of the secondary gives the peak, 1.414 times as much. The DC value of the output is the mean of the pulses: the scope’s own mean of channel 1 must agree with it.',
    done: {
      kind: 'all',
      checks: ['sec-rms', 'out-meter'].map((task) => ({ kind: 'recorded', task }) as const),
    },
  },
  ...readOutputSteps('ch1'),
  {
    id: 'piv',
    text: 'Switch channel 2 to DC coupling and read its positive peak: the voltage that a diode that is off has across it.',
    why: 'With the minus as the ground, channel 2 shows the first AC pin. When it is at its positive peak, D3, from the minus to that pin, is the diode that is off, and has that voltage across it the wrong way. It is one peak less one drop, not two peaks: that is the advantage of a bridge over a centre tap.',
    done: { kind: 'recorded', task: 'piv' },
  },
];

const solution: SolutionStep[] = [
  { do: 'seat', ref: 'BR1', at: 'e1' },
  { do: 'seat', ref: 'R1', at: 'd2' },
  { do: 'lead', from: 'a4', to: 'a6' },
  { do: 'lead', from: 'T1.S1', to: 'a1' },
  { do: 'lead', from: 'T1.S2', to: 'a3' },
  { do: 'lead', from: `${SCOPE}.CH1`, to: 'b2' },
  { do: 'lead', from: `${SCOPE}.CH2`, to: 'b1' },
  { do: 'lead', from: `${SCOPE}.CH1G`, to: 'b4' },
  { do: 'lead', from: `${SCOPE}.CH2G`, to: 'c4' },
  setScope('ch2On', true),
  { do: 'lead', from: `${METER}.VΩ`, to: 'c2' },
  { do: 'lead', from: `${METER}.COM`, to: 'c6' },
  { do: 'set', ref: METER, key: 'mode', value: 'vdc' },
  { do: 'lead', from: `${METER2}.VΩ`, to: 'T1.S1' },
  { do: 'lead', from: `${METER2}.COM`, to: 'T1.S2' },
  { do: 'set', ref: METER2, key: 'mode', value: 'vac' },
  ...mainsLeads,
  { do: 'set', ref: MAINS, key: 'output', value: true },
  setScope('timeDiv', MAINS_TIME_BASE),
  { do: 'record', task: 'sec-rms' },
  { do: 'record', task: 'out-meter' },
  ...readOutputSolution('ch1'),
  setScope('ch2Coupling', 'dc'),
  { do: 'record', task: 'piv' },
];

export const bridgeRectifier: Experiment = {
  slug: 'bridge-rectifier',
  title: 'Bridge rectifier',
  group: 'ac',
  level: 2,
  minutes: 50,
  objective:
    'Build a bridge rectifier on a mains transformer, and measure the DC value of its output with a multimeter and with the oscilloscope, its RMS value, its ripple factor and its frequency, and the peak inverse voltage of its diodes. Show that it makes full use of the secondary, with no centre tap.',
  theory: [
    {
      kind: 'p',
      text: 'Four diodes joined in a ring pass the current from the AC input to the load by two of them at a time, whichever way the input is going: D1 and D4 in one half cycle, D2 and D3 in the other. The load sees a pulse of the same direction in each half cycle, with no centre tap in the transformer, and the whole secondary is used.',
    },
    {
      kind: 'math',
      latex:
        'V_{dc} = \\dfrac{2(V_m - 2V_D)}{\\pi}\\ \\text{(ideal: } 2V_m/\\pi\\text{)}, \\quad V_{rms} = \\dfrac{V_m}{\\sqrt{2}}, \\quad \\gamma = 0.483, \\quad \\eta = 81.1\\,\\%, \\quad f_{out} = 2f, \\quad PIV = V_m - V_D',
    },
    {
      kind: 'p',
      text: 'Two diodes are in the path of the current at any time, so the output is two drops lower than the peak of the secondary: V_m − 2V_D. The diodes that are off have only the peak of the secondary less one drop across them, half of what the centre-tap circuit needs. The price is the second drop, which matters in a low voltage supply.',
    },
    {
      kind: 'p',
      text: 'The secondary is joined to nothing but the bridge, so it is not at the ground of the output, and the scope, which has one ground for both its channels, is joined to the minus of the output. What it shows on the AC pins is what the diodes make of the secondary: the pin is at the peak less a drop in one half cycle, and a drop below the minus in the other.',
    },
  ],
  requires: {
    parts: ['Transformer 230 V / 12 V', 'Bridge rectifier', 'Resistor 1 kΩ'],
    instruments: ['Mains supply', 'Oscilloscope', 'Multimeter (2)'],
  },
  diagram,
  reference: 'topology',
  bench: { V1: MAINS },
  names: {
    ...TRANSFORMER_NAMES,
    'D1.A': 'BR1.AC1',
    'D1.K': 'BR1.+',
    'D2.A': 'BR1.AC2',
    'D2.K': 'BR1.+',
    'D3.A': 'BR1.-',
    'D3.K': 'BR1.AC1',
    'D4.A': 'BR1.-',
    'D4.K': 'BR1.AC2',
  },
  start: [
    mainsStart,
    { do: 'instrument', type: 'scope', ref: SCOPE },
    { do: 'instrument', type: 'dmm', ref: METER, x: -250 },
    { do: 'instrument', type: 'dmm', ref: METER2, x: -80 },
    transformerStart,
    { do: 'part', type: 'bridge-rectifier', ref: 'BR1', x: -250, y: 130 },
    { do: 'part', type: 'resistor', ref: 'R1', x: -200, y: 130, set: { resistance: LOAD } },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'Output of the bridge rectifier',
      columns: [
        { id: 'dc', label: 'DC value (scope)', unit: 'V' },
        { id: 'meter', label: 'DC value (multimeter)', unit: 'V' },
        { id: 'rms', label: 'RMS, whole output', unit: 'V' },
        { id: 'ac', label: 'RMS of the ripple', unit: 'V' },
        { id: 'ripple', label: 'Ripple factor' },
        { id: 'eff', label: 'Efficiency', unit: '%' },
      ],
      rows: [
        {
          label: 'Measured',
          cells: {
            dc: { kind: 'task', task: 'out-dc' },
            meter: { kind: 'task', task: 'out-meter' },
            rms: { kind: 'task', task: 'out-rms' },
            ac: { kind: 'task', task: 'out-ac' },
            ripple: { kind: 'formula', formula: 'ac / dc', unit: '', digits: 4 },
            eff: { kind: 'formula', formula: '100 * (dc / rms) ^ 2', unit: '', digits: 3 },
          },
        },
        {
          label: 'Expected (drop 0.5 V)',
          cells: {
            dc: { kind: 'expected', task: 'out-dc' },
            meter: { kind: 'expected', task: 'out-meter' },
            rms: { kind: 'expected', task: 'out-rms' },
            ac: { kind: 'expected', task: 'out-ac' },
            ripple: { kind: 'formula', formula: 'ac / dc', unit: '', digits: 4 },
            eff: { kind: 'formula', formula: '100 * (dc / rms) ^ 2', unit: '', digits: 3 },
          },
        },
      ],
    },
    {
      title: 'The transformer and the diodes',
      columns: [
        { id: 'peak', label: 'Peak of the secondary', unit: 'V' },
        { id: 'out', label: 'Peak of the output', unit: 'V' },
        { id: 'drop', label: 'Drop across two diodes', unit: 'V' },
        { id: 'piv', label: 'Peak inverse voltage', unit: 'V' },
        { id: 'f', label: 'Output frequency', unit: 'Hz' },
      ],
      rows: [
        {
          label: 'Readings',
          cells: {
            peak: { kind: 'formula', formula: "t('sec-rms') * sqrt(2)", unit: 'V' },
            out: { kind: 'task', task: 'out-peak' },
            drop: { kind: 'formula', formula: 'peak - out', unit: 'V' },
            piv: { kind: 'task', task: 'piv' },
            f: { kind: 'task', task: 'out-frequency' },
          },
        },
        {
          label: 'Expected (drop 0.5 V)',
          cells: {
            peak: { kind: 'formula', formula: "e('sec-rms') * sqrt(2)", unit: 'V' },
            out: { kind: 'expected', task: 'out-peak' },
            drop: { kind: 'formula', formula: 'peak - out', unit: 'V' },
            piv: { kind: 'expected', task: 'piv' },
            f: { kind: 'expected', task: 'out-frequency' },
          },
        },
      ],
    },
  ],
  expectedObservations: [
    'The multimeter across the secondary reads 11.9 V on AC volts: the same winding as in the half-wave circuit.',
    'Channel 1 shows positive half sine waves, 100 a second, with no gap between them. Their peak is 15.9 V: the peak of the secondary, 16.9 V, less two diode drops of 0.5 V.',
    'The DC value of the output is 9.8 V on the multimeter, and the scope’s mean of channel 1 agrees with it to a few percent.',
    'The ripple factor is 0.53 and the efficiency 78 %, close to the centre-tap circuit’s; but the transformer has no tap, and its whole secondary is in use in both half cycles.',
    'Channel 2, on the first AC pin, goes up to 16.4 V and down to about −0.5 V, never to −16.9 V: the diodes of the bridge keep the AC pins within a drop of the output.',
  ],
  equations: [
    { label: 'Peak of the output', latex: 'V_{o,max} = V_m - 2V_D' },
    { label: 'DC value, ideal', latex: 'V_{dc} = 2V_m / \\pi' },
    { label: 'RMS value, ideal', latex: 'V_{rms} = V_m / \\sqrt{2}' },
    { label: 'Ripple factor', latex: '\\gamma = V_{ac} / V_{dc} = \\sqrt{(V_{rms}/V_{dc})^2 - 1}' },
    { label: 'Rectification efficiency', latex: '\\eta = V_{dc}^2 / V_{rms}^2' },
    { label: 'Peak inverse voltage', latex: 'PIV = V_m - V_D' },
  ],
  analysis: [
    {
      kind: 'p',
      text: 'The first table compares the DC value read by the scope with the one read by the multimeter: they are two instruments reading the same mean, and must agree to better than their tolerances. The ripple factor and the efficiency, worked out from your readings and from the equations, are those of the centre-tap circuit, because both rectify both half cycles; the bridge needs no tap.',
    },
    {
      kind: 'p',
      text: 'The second table gives the peak of the secondary from the multimeter, and the drop across the two diodes in the path of the current as the difference between that peak and the peak of the output. The peak inverse voltage is read on channel 2: it is half that of the centre-tap circuit for the same secondary.',
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'Why is the output of a bridge rectifier two diode drops lower than the secondary?',
      answer:
        'Two diodes are in series with the load in each half cycle: one from the input to the plus and one from the minus back to the other end. Each drops about 0.5 V to 0.7 V.',
    },
    {
      id: 'q2',
      text: 'What is the advantage of the bridge over the centre-tap circuit, and what does it cost?',
      answer:
        'It needs no centre tap, uses the whole secondary in both half cycles, and its diodes need only half the peak inverse voltage. It costs four diodes instead of two, and a second diode drop in the path.',
    },
    {
      id: 'q3',
      text: 'Why must the scope be joined to the minus of the output, and not to a point of the secondary?',
      answer:
        'The scope has one ground for its channels, and the secondary is floating. A ground on it would short out part of the bridge, since the other end is then joined to the output through a diode. The minus is the ground of the output, and the circuit is read against it.',
    },
    {
      id: 'q4',
      text: 'The DC value on the multimeter and the mean on the scope disagree by a small amount. What can cause it?',
      answer:
        'Each has its own uncertainty: the scope reads a finite number of cycles, and the multimeter averages. Both read the mean of the same wave, so a large difference would mean that one of them is not on DC, or not across the load.',
    },
  ],
  solution,
};

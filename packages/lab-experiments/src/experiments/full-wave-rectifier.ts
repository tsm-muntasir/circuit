import type { Experiment, Step, SolutionStep, Task } from '../types.ts';
import { MAINS, SCOPE, coupling, setScope, waveTask } from './acKit.ts';
import {
  MAINS_TIME_BASE,
  SECONDARY_PEAK,
  TRANSFORMER,
  mainsStep,
  mainsTimeBase,
  outputTasks,
  readOutputSolution,
  readOutputSteps,
  transformerSketch,
} from './rectKit.ts';

const LOAD = 1000;

/**
 * The centre-tap transformer in the diagram is two coupled pairs of windings on one primary: each half of the secondary has its
 * own copy of the primary, so the diagram has K1 and K2 with their primaries in parallel. K2 has its primary the other way
 * round, which is what makes the second half of the secondary swing the other way from the first.
 */
const diagram = (() => {
  const s = transformerSketch('full-wave', 'Full-wave centre-tap rectifier');
  const half = { inductance1: 20, inductance2: 0.0543, coupling: 0.995 };
  s.part('k1', 'coupled_inductors', { x: 260, y: 140 }, half, 0);
  s.part('k2', 'coupled_inductors', { x: 260, y: 300 }, half, 0);
  s.part(
    'd1',
    'diode',
    { x: 440, y: 100 },
    { saturationCurrent: 7.69e-8, emissionCoefficient: 1.45 },
    0,
  );
  s.part(
    'd2',
    'diode',
    { x: 440, y: 260 },
    { saturationCurrent: 7.69e-8, emissionCoefficient: 1.45 },
    0,
  );
  s.part('r1', 'resistor', { x: 600, y: 180 }, { resistance: LOAD }, 90);
  s.part('g1', 'ground', { x: 360, y: 400 });
  // The primaries, in parallel across the source.
  s.wire(s.t('v1', 'P'), s.t('k1', 'A1'), [{ x: 100, y: 100 }]);
  s.wire(s.t('v1', 'N'), s.t('k1', 'B1'), [
    { x: 160, y: 260 },
    { x: 160, y: 180 },
  ]);
  s.wire(s.t('v1', 'N'), s.t('k2', 'A1'));
  s.wire(s.t('v1', 'P'), s.t('k2', 'B1'), [
    { x: 40, y: 180 },
    { x: 40, y: 340 },
  ]);
  // The two ends of the secondary to the anodes, the centre tap to the ground.
  s.wire(s.t('k1', 'A2'), s.t('d1', 'A'));
  s.wire(s.t('k2', 'A2'), s.t('d2', 'A'));
  s.wire(s.t('k1', 'B2'), s.t('g1', 'G'), [{ x: 360, y: 180 }]);
  s.wire(s.t('k2', 'B2'), s.t('g1', 'G'), [{ x: 360, y: 340 }]);
  // The cathodes to the load, and the load to the ground.
  s.wire(s.t('d1', 'K'), s.t('r1', 'A'), [{ x: 600, y: 100 }]);
  s.wire(s.t('d2', 'K'), s.t('r1', 'A'), [
    { x: 520, y: 260 },
    { x: 520, y: 140 },
  ]);
  s.wire(s.t('r1', 'B'), s.t('g1', 'G'), [{ x: 600, y: 400 }]);
  return s.doc;
})();

const where = { ground: 'T2.CT' } as const;

const tasks: Task[] = [
  waveTask({
    id: 'sec-peak',
    label: 'Peak of one half of the secondary (S1 against the centre tap)',
    channel: 'ch1',
    at: 'T2.S1',
    ...where,
    quantity: 'max',
    expected: SECONDARY_PEAK,
    unit: 'V',
    tolerance: { relative: 0.03 },
    requires: [coupling('ch1', 'dc'), mainsTimeBase()],
    setup:
      'Set the time base to 10 ms a division and channel 1 to DC coupling, with its clip on the centre tap.',
  }),
  waveTask({
    id: 'sec-min',
    label: 'Negative peak of that half of the secondary',
    channel: 'ch1',
    at: 'T2.S1',
    ...where,
    quantity: 'min',
    expected: SECONDARY_PEAK,
    unit: 'V',
    tolerance: { relative: 0.03 },
    requires: [coupling('ch1', 'dc'), mainsTimeBase()],
    setup:
      'Set the time base to 10 ms a division and channel 1 to DC coupling, with its clip on the centre tap.',
  }),
  ...outputTasks('full-wave', 'R1.A', 'R1.B', 'ch2', 100, SECONDARY_PEAK, 0.04),
];

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push R1 into the breadboard from column 5 to column 9. Leave the transformer and the two diodes on the table.',
    why: 'The centre-tap transformer has five terminals and does not fit on the breadboard, and the diodes are joined with leads to the two ends of its secondary.',
    hint: 'Type d5 for R1 in its hole field.',
    done: { kind: 'partPlaced', ref: 'R1', on: 'board' },
  },
  {
    id: 'rectifier',
    text: 'Join S1 to the anode of D1, S2 to the anode of D2, and the cathodes of both to the top of R1 (column 5). Join the centre tap CT to the bottom of R1 (column 9).',
    why: 'Each half of the secondary swings above the centre tap in turn, half a cycle apart. D1 passes one half cycle and D2 the other, and both send the current through R1 the same way. The centre tap is the return of both.',
    hint: 'Leads from T2.S1 to D1.A, T2.S2 to D2.A, D1.K to a5, D2.K to b5 and T2.CT to a9.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'T2.S1', b: 'D1.A' },
        { kind: 'joined', a: 'T2.S2', b: 'D2.A' },
        { kind: 'joined', a: 'D1.K', b: 'R1.A' },
        { kind: 'joined', a: 'D2.K', b: 'R1.A' },
        { kind: 'joined', a: 'T2.CT', b: 'R1.B' },
      ],
    },
  },
  {
    id: 'scope',
    text: 'Put the probe of channel 1 on S1 with its clip on the centre tap, the probe of channel 2 on the output (column 5) with its clip on column 9, and switch channel 2 on.',
    why: 'Channel 1 shows one half of the secondary and channel 2 the output of the rectifier. Both are measured from the centre tap, which is the return of the circuit.',
    hint: 'Leads from OSC1.CH1 to T2.S1, OSC1.CH1G to T2.CT, OSC1.CH2 to c5 and OSC1.CH2G to c9.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'OSC1.CH1', b: 'T2.S1' },
        { kind: 'joined', a: 'OSC1.CH2', b: 'R1.A' },
        { kind: 'joined', a: 'OSC1.CH2G', b: 'R1.B' },
        { kind: 'settingIs', instrument: SCOPE, key: 'ch2On', value: true },
      ],
    },
  },
  {
    ...mainsStep,
    text: 'Join the live (L) and neutral (N) sockets of the mains supply to the primary of the transformer, T2.P1 and T2.P2, and switch the supply on.',
    hint: 'In the Connections tab add leads from AC1.L to T2.P1 and from AC1.N to T2.P2, then switch the output of the supply on.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'AC1.L', b: 'T2.P1' },
        { kind: 'joined', a: 'AC1.N', b: 'T2.P2' },
        { kind: 'settingIs', instrument: MAINS, key: 'output', value: true },
      ],
    },
  },
  {
    id: 'timebase',
    text: 'Set the time base to 10 ms a division, so that five cycles of the 50 Hz supply are on the screen.',
    why: 'The scope needs several whole cycles to find a mean, an RMS and a frequency, and at least forty samples in each.',
    done: mainsTimeBase(),
  },
  {
    id: 'secondary-read',
    text: 'Read the positive and the negative peak of S1 on channel 1.',
    why: 'Each half of the secondary is a 50 Hz sine wave about the centre tap. The other half is the same wave upside down: when S1 is at its positive peak, S2 is at its negative one. The negative peak of S1 is what D1 has against it when the output is at zero.',
    done: {
      kind: 'all',
      checks: ['sec-peak', 'sec-min'].map((task) => ({ kind: 'recorded', task }) as const),
    },
  },
  ...readOutputSteps('ch2'),
];

const solution: SolutionStep[] = [
  { do: 'seat', ref: 'R1', at: 'd5' },
  { do: 'lead', from: 'T2.S1', to: 'D1.A' },
  { do: 'lead', from: 'T2.S2', to: 'D2.A' },
  { do: 'lead', from: 'D1.K', to: 'a5' },
  { do: 'lead', from: 'D2.K', to: 'b5' },
  { do: 'lead', from: 'T2.CT', to: 'a9' },
  { do: 'lead', from: `${SCOPE}.CH1`, to: 'T2.S1' },
  { do: 'lead', from: `${SCOPE}.CH1G`, to: 'T2.CT' },
  { do: 'lead', from: `${SCOPE}.CH2`, to: 'c5' },
  { do: 'lead', from: `${SCOPE}.CH2G`, to: 'c9' },
  setScope('ch2On', true),
  { do: 'lead', from: `${MAINS}.L`, to: 'T2.P1' },
  { do: 'lead', from: `${MAINS}.N`, to: 'T2.P2' },
  { do: 'set', ref: MAINS, key: 'output', value: true },
  setScope('timeDiv', MAINS_TIME_BASE),
  { do: 'record', task: 'sec-peak' },
  { do: 'record', task: 'sec-min' },
  ...readOutputSolution('ch2'),
];

export const fullWaveRectifier: Experiment = {
  slug: 'full-wave-rectifier',
  title: 'Full-wave rectifier with a centre-tap transformer',
  group: 'ac',
  level: 2,
  minutes: 50,
  objective:
    'Build a full-wave rectifier on a centre-tap transformer, and measure with the oscilloscope the peak, the DC value, the RMS value, the ripple and the frequency of its output, and the peak inverse voltage of its diodes. Compare the ripple factor and the efficiency with those of the half-wave rectifier.',
  theory: [
    {
      kind: 'p',
      text: 'A centre-tap transformer has a secondary in two equal halves. About the centre tap, the two ends swing in opposite directions: when S1 is positive, S2 is negative by the same amount. A diode on each end passes the half cycle in which its end is positive, so the load gets a pulse of the same direction for every half cycle of the supply, twice as many as with one diode.',
    },
    {
      kind: 'math',
      latex:
        'V_{dc} = \\dfrac{2V_m}{\\pi}, \\quad V_{rms} = \\dfrac{V_m}{\\sqrt{2}}, \\quad \\gamma = \\sqrt{\\left(\\dfrac{V_{rms}}{V_{dc}}\\right)^2 - 1} = 0.483, \\quad \\eta = \\dfrac{V_{dc}^2}{V_{rms}^2} = 81.1\\,\\%, \\quad f_{out} = 2 f',
    },
    {
      kind: 'p',
      text: 'Here V_m is the peak of one half of the secondary. Only one diode conducts at a time, so the output is V_m less one diode drop V_D. The diode that is off has the other half of the secondary against it as well as its own: its anode is at −V_m, and its cathode at the output, V_m − V_D. The peak inverse voltage is 2V_m − V_D, twice what the half-wave circuit needs for the same output.',
    },
  ],
  requires: {
    parts: ['Centre-tap transformer 230 V / 12-0-12 V', 'Diode 1N4007 (2)', 'Resistor 1 kΩ'],
    instruments: ['Mains supply', 'Oscilloscope'],
  },
  diagram,
  reference: 'topology',
  bench: { V1: MAINS },
  names: {
    'K1.A1': 'T2.P1',
    'K1.B1': 'T2.P2',
    'K2.A1': 'T2.P2',
    'K2.B1': 'T2.P1',
    'K1.A2': 'T2.S1',
    'K1.B2': 'T2.CT',
    'K2.A2': 'T2.S2',
    'K2.B2': 'T2.CT',
  },
  start: [
    { do: 'instrument', type: 'mains', ref: MAINS },
    { do: 'instrument', type: 'scope', ref: SCOPE },
    {
      do: 'part',
      type: 'transformer-ct',
      ref: 'T2',
      x: -330,
      y: 140,
      set: {
        turnsRatio: TRANSFORMER.turnsRatio,
        primaryInductance: TRANSFORMER.primaryInductance,
        coupling: TRANSFORMER.coupling,
        primaryResistance: TRANSFORMER.primaryResistance,
        secondaryResistance: TRANSFORMER.secondaryResistance,
      },
    },
    { do: 'part', type: 'diode', ref: 'D1', x: -250, y: 40, set: { model: '1N4007' } },
    { do: 'part', type: 'diode', ref: 'D2', x: -250, y: 240, set: { model: '1N4007' } },
    { do: 'part', type: 'resistor', ref: 'R1', x: -200, y: 130, set: { resistance: LOAD } },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'Output of the full-wave rectifier',
      columns: [
        { id: 'dc', label: 'DC value', unit: 'V' },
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
        { id: 'peak', label: 'Peak of one half', unit: 'V' },
        { id: 'out', label: 'Peak of the output', unit: 'V' },
        { id: 'drop', label: 'Drop across a diode', unit: 'V' },
        { id: 'piv', label: 'Peak inverse voltage', unit: 'V' },
        { id: 'f', label: 'Output frequency', unit: 'Hz' },
      ],
      rows: [
        {
          label: 'Readings',
          cells: {
            peak: { kind: 'task', task: 'sec-peak' },
            out: { kind: 'task', task: 'out-peak' },
            drop: { kind: 'formula', formula: 'peak - out', unit: 'V' },
            piv: { kind: 'formula', formula: "abs(t('sec-min')) + t('out-peak')", unit: 'V' },
            f: { kind: 'task', task: 'out-frequency' },
          },
        },
        {
          label: 'Expected (drop 0.5 V)',
          cells: {
            peak: { kind: 'expected', task: 'sec-peak' },
            out: { kind: 'expected', task: 'out-peak' },
            drop: { kind: 'formula', formula: 'peak - out', unit: 'V' },
            piv: { kind: 'formula', formula: "e('sec-min') + e('out-peak')", unit: 'V' },
            f: { kind: 'expected', task: 'out-frequency' },
          },
        },
      ],
    },
  ],
  expectedObservations: [
    'Channel 1 shows a sine wave of 16.9 V peak about the centre tap. Moved to S2, it would show the same wave upside down.',
    'The output on channel 2 is a train of positive half sine waves, 100 a second: twice the frequency of the supply, with no gap between them.',
    'The DC value of the output is 10.2 V, about 63 % of its peak. Its RMS value is 11.5 V.',
    'The ripple is smaller than in the half-wave circuit: the RMS of the AC part is 5.2 V, and the ripple factor 0.51 against 1.2. 80 % of the power of the output is DC.',
    'The voltage across D1 swings between a drop of 0.5 V and −33 V. The 33 V is the negative peak of S1 and the peak of the output, added: the peak inverse voltage.',
  ],
  equations: [
    {
      label: 'Peak of one half of the secondary',
      latex: 'V_m = \\sqrt{2}\\,\\dfrac{k\\,V_{mains}}{n}',
    },
    { label: 'DC value, ideal', latex: 'V_{dc} = 2V_m / \\pi' },
    { label: 'RMS value, ideal', latex: 'V_{rms} = V_m / \\sqrt{2}' },
    { label: 'Ripple factor', latex: '\\gamma = V_{ac} / V_{dc} = \\sqrt{(V_{rms}/V_{dc})^2 - 1}' },
    { label: 'Rectification efficiency', latex: '\\eta = V_{dc}^2 / V_{rms}^2' },
    { label: 'Peak inverse voltage', latex: 'PIV = 2V_m - V_D' },
  ],
  analysis: [
    {
      kind: 'p',
      text: 'The first table works out the ripple factor and the efficiency from your readings and from the equations with a diode drop of 0.5 V. Compare them with the half-wave circuit: the DC value is twice as high for the same transformer, and the ripple factor is less than half. Compare also the ideal values 0.483 and 81.1 %: the drop of the diode takes a little of each.',
    },
    {
      kind: 'p',
      text: 'The second table gives the peak inverse voltage as the sum of the negative peak of the secondary and the peak of the output, from your readings and from the equations. The scope has one common ground, so it cannot show the voltage across a diode directly: the voltage is worked out from two readings taken from the centre tap. The diode has both of them against it. A diode for this circuit needs a rating of twice V_m, and a margin on top of that.',
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'Why is the frequency of the output twice that of the supply?',
      answer:
        'The circuit passes both half cycles in the same direction. D1 takes the half cycle in which S1 is positive, D2 the one in which S2 is positive, so there are two pulses in each cycle.',
    },
    {
      id: 'q2',
      text: 'What is the peak inverse voltage of each diode, and why is it twice the peak of one half?',
      answer:
        'About 2V_m. The diode that is off has the cathode at the output peak, V_m, and its anode at the negative peak of its half, −V_m. The two add.',
    },
    {
      id: 'q3',
      text: 'What is the advantage of the full-wave circuit over the half-wave one, and what does it cost?',
      answer:
        'The ripple factor is 0.48 against 1.21, the DC value twice as large and the ripple frequency twice as high, which makes it easier to filter. It costs a transformer with a centre tap, and diodes rated for twice the peak.',
    },
    {
      id: 'q4',
      text: 'The output of this circuit is only V_m, not 2V_m. Why does it not use the whole secondary?',
      answer:
        'At any moment only one half of the secondary is in the circuit. The other half is reverse biased out of it. Each half is used for half of the time, so the transformer must be rated for the full secondary current at half the voltage.',
    },
  ],
  solution,
};

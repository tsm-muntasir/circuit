import type { Experiment, Step, Task } from '../types.ts';
import { MAINS, SCOPE, coupling, setScope, waveTask } from './acKit.ts';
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

const LOAD = 1000;

const diagram = (() => {
  const s = transformerSketch('half-wave', 'Half-wave rectifier');
  s.part(
    'd1',
    'diode',
    { x: 440, y: 120 },
    { saturationCurrent: 7.69e-8, emissionCoefficient: 1.45 },
    0,
  );
  s.part('r1', 'resistor', { x: 540, y: 200 }, { resistance: LOAD }, 90);
  s.part(
    'k1',
    'coupled_inductors',
    { x: 260, y: 200 },
    { inductance1: 20, inductance2: 0.0543, coupling: 0.995 },
    0,
  );
  s.part('g1', 'ground', { x: 540, y: 320 });
  s.wire(s.t('v1', 'P'), s.t('k1', 'A1'), [
    { x: 100, y: 120 },
    { x: 200, y: 120 },
  ]);
  s.wire(s.t('v1', 'N'), s.t('k1', 'B1'), [
    { x: 100, y: 280 },
    { x: 200, y: 280 },
  ]);
  s.wire(s.t('k1', 'A2'), s.t('d1', 'A'), [{ x: 320, y: 120 }]);
  s.wire(s.t('d1', 'K'), s.t('r1', 'A'), [{ x: 540, y: 120 }]);
  s.wire(s.t('r1', 'B'), s.t('g1', 'G'));
  s.wire(s.t('k1', 'B2'), s.t('g1', 'G'), [
    { x: 320, y: 280 },
    { x: 540, y: 280 },
  ]);
  return s.doc;
})();

const where = { ground: 'T1.S2' } as const;

const tasks: Task[] = [
  waveTask({
    id: 'sec-peak',
    label: 'Peak of the secondary of the transformer',
    channel: 'ch1',
    at: 'T1.S1',
    ...where,
    quantity: 'max',
    expected: SECONDARY_PEAK,
    unit: 'V',
    tolerance: { relative: 0.03 },
    requires: [coupling('ch1', 'dc'), mainsTimeBase()],
    setup: 'Set the time base to 10 ms a division and channel 1 to DC coupling.',
  }),
  waveTask({
    id: 'piv',
    label: 'Peak inverse voltage across D1 (the negative peak of the secondary)',
    channel: 'ch1',
    at: 'T1.S1',
    ...where,
    quantity: 'min',
    expected: `rect('half-wave','piv',${SECONDARY_PEAK},${DIODE_DROP})`,
    unit: 'V',
    tolerance: { relative: 0.03 },
    requires: [coupling('ch1', 'dc'), mainsTimeBase()],
    setup: 'Set the time base to 10 ms a division and channel 1 to DC coupling.',
  }),
  ...outputTasks('half-wave', 'R1.A', 'R1.B', 'ch2', 50, SECONDARY_PEAK).map((task) => ({
    ...task,
    measure:
      task.measure.kind === 'waveform'
        ? { ...task.measure, channel: 'ch2' as const }
        : task.measure,
  })),
];

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push D1 into the breadboard, with its band (the cathode) towards column 5, and R1 after it: D1 from column 1 to 5, and R1 from 5 to 9.',
    why: 'The diode lets current go one way, from the anode to the cathode. The load is after it, so the current goes through the load in one direction only.',
    hint: 'Type e1 for D1 and d5 for R1 in their hole fields. The band of D1 is its cathode.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'partPlaced', ref: 'D1', on: 'board' },
        { kind: 'partPlaced', ref: 'R1', on: 'board' },
      ],
    },
  },
  {
    id: 'secondary',
    text: 'Join the secondary of the transformer to the circuit: S1 to the anode of D1 (column 1) and S2 to the bottom of R1 (column 9).',
    why: 'Only the secondary, 12 V, goes to the rectifier. The primary is the mains, and is joined to nothing else.',
    hint: 'Leads from T1.S1 to a1 and from T1.S2 to a9.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'T1.S1', b: 'D1.A' },
        { kind: 'joined', a: 'T1.S2', b: 'R1.B' },
      ],
    },
  },
  {
    id: 'scope',
    text: 'Put the probe of channel 1 on the secondary (column 1) and that of channel 2 on the output (column 5), with both clips on column 9, and switch channel 2 on.',
    why: 'Channel 1 shows the input of the rectifier and channel 2 its output. Both are measured from the bottom of the load, which is the secondary’s own return.',
    hint: 'Leads from OSC1.CH1 to b1, OSC1.CH2 to b5, OSC1.CH1G to b9 and OSC1.CH2G to c9.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'OSC1.CH1', b: 'D1.A' },
        { kind: 'joined', a: 'OSC1.CH2', b: 'R1.A' },
        { kind: 'joined', a: 'OSC1.CH1G', b: 'R1.B' },
        { kind: 'joined', a: 'OSC1.CH2G', b: 'R1.B' },
        { kind: 'settingIs', instrument: SCOPE, key: 'ch2On', value: true },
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
    text: 'Read the peak of the secondary on channel 1, and its negative peak.',
    why: 'The negative peak of the secondary is the voltage that D1 has across it the wrong way when it is not conducting: the peak inverse voltage. The diode must be rated for more than that.',
    done: {
      kind: 'all',
      checks: ['sec-peak', 'piv'].map((task) => ({ kind: 'recorded', task }) as const),
    },
  },
  ...readOutputSteps('ch2'),
];

export const halfWaveRectifier: Experiment = {
  slug: 'half-wave-rectifier',
  title: 'Half-wave rectifier',
  group: 'ac',
  level: 2,
  minutes: 45,
  objective:
    'Build a half-wave rectifier on a mains transformer, and measure with the oscilloscope the peak, the DC value, the RMS value and the ripple of its output, and the peak inverse voltage of its diode. Work out the ripple factor and the rectification efficiency from the readings.',
  theory: [
    {
      kind: 'p',
      text: 'A diode conducts when its anode is more positive than its cathode by about 0.5 V to 0.7 V. In series with a load across an AC source, it passes the positive half of each cycle and blocks the negative half: the output is a train of half sine waves, always of one sign. It has a mean value (a DC part) and a part that varies (the ripple).',
    },
    {
      kind: 'math',
      latex:
        'V_{dc} = \\dfrac{V_m}{\\pi}, \\quad V_{rms} = \\dfrac{V_m}{2}, \\quad \\gamma = \\dfrac{V_{ac}}{V_{dc}} = \\sqrt{\\left(\\dfrac{V_{rms}}{V_{dc}}\\right)^2 - 1} = 1.21, \\quad \\eta = \\dfrac{V_{dc}^2}{V_{rms}^2} = 40.6\\,\\%',
    },
    {
      kind: 'p',
      text: 'These are for an ideal diode. With a drop V_D the output starts when the secondary reaches V_D and stops as it falls to it, which lowers the peak to V_m − V_D and the mean a little more than that. The peak inverse voltage (PIV) of the diode is the largest voltage it has across it the wrong way: for the half-wave circuit without a capacitor it is V_m. The transformer takes the 230 V of the mains down to 11.9 V RMS (peak 16.9 V) at its secondary: the turns ratio 19.2 less 0.5 % for the coupling of the two windings.',
    },
  ],
  requires: {
    parts: ['Transformer 230 V / 12 V', 'Diode 1N4007', 'Resistor 1 kΩ'],
    instruments: ['Mains supply', 'Oscilloscope'],
  },
  diagram,
  reference: 'topology',
  bench: { V1: MAINS },
  names: TRANSFORMER_NAMES,
  start: [
    mainsStart,
    { do: 'instrument', type: 'scope', ref: SCOPE },
    transformerStart,
    { do: 'part', type: 'diode', ref: 'D1', x: -250, y: 130, set: { model: '1N4007' } },
    { do: 'part', type: 'resistor', ref: 'R1', x: -200, y: 130, set: { resistance: LOAD } },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'Output of the half-wave rectifier',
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
      title: 'The transformer and the diode',
      columns: [
        { id: 'peak', label: 'Peak of the secondary', unit: 'V' },
        { id: 'out', label: 'Peak of the output', unit: 'V' },
        { id: 'drop', label: 'Drop across D1', unit: 'V' },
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
            piv: { kind: 'formula', formula: "abs(t('piv'))", unit: 'V' },
            f: { kind: 'task', task: 'out-frequency' },
          },
        },
      ],
    },
  ],
  expectedObservations: [
    'The secondary of the transformer is a sine wave of 16.9 V peak at 50 Hz on channel 1.',
    'The output on channel 2 is a train of positive half sine waves, 50 a second, as high as the secondary less about 0.5 V, and flat at zero for the other half of each cycle.',
    'The DC value of the output is 5.0 V, about a third of its peak. Its RMS value is 8.0 V, nearly half of it.',
    'The ripple is as large as the DC value: the RMS of the AC part is 6.0 V, and the ripple factor 1.2. Only 40 % of the power of the output is DC.',
    'The negative peak of the secondary, 16.9 V, is the peak inverse voltage that D1 has to stand.',
  ],
  equations: [
    { label: 'Secondary peak', latex: 'V_m = \\sqrt{2}\\,\\dfrac{k\\,V_{mains}}{n}' },
    { label: 'DC value, ideal', latex: 'V_{dc} = V_m / \\pi' },
    { label: 'RMS value, ideal', latex: 'V_{rms} = V_m / 2' },
    { label: 'Ripple factor', latex: '\\gamma = V_{ac} / V_{dc} = \\sqrt{(V_{rms}/V_{dc})^2 - 1}' },
    { label: 'Rectification efficiency', latex: '\\eta = P_{dc} / P_{ac} = V_{dc}^2 / V_{rms}^2' },
    { label: 'Peak inverse voltage', latex: 'PIV = V_m' },
  ],
  analysis: [
    {
      kind: 'p',
      text: 'The first table works out the ripple factor γ = V_ac / V_dc and the efficiency η = (V_dc / V_rms)² from your readings, and from the values that the equations give with a diode drop of 0.5 V. They agree to a few percent. Compare them with the ideal values 1.21 and 40.6 %: the drop of the diode takes a little of each.',
    },
    {
      kind: 'p',
      text: 'The second table gives the drop across the diode as the peak of the secondary less the peak of the output, and the peak inverse voltage from the negative peak of the secondary. Choose the diode for a PIV above that, with a margin of two.',
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'Why is the frequency of the output the same as that of the supply and not twice it?',
      answer:
        'There is one pulse for each cycle, because the negative half is blocked. A full-wave rectifier has two.',
    },
    {
      id: 'q2',
      text: 'The ripple factor of a half-wave rectifier is 1.2. What does that say about the output?',
      answer:
        'The AC part of the output is larger than its DC part. It is a pulsating voltage, not a steady one, and needs a filter before it can supply electronics.',
    },
    {
      id: 'q3',
      text: 'What PIV must the diode withstand if the secondary is 12 V RMS, and why does a capacitor across the load change it?',
      answer:
        'The peak of the secondary, 17 V, so a diode of 50 V or more. With a filter capacitor the cathode is held at the peak while the anode goes to the negative peak, so the diode has 34 V across it.',
    },
    {
      id: 'q4',
      text: 'The measured DC value is a little below Vm/π − V_D/π. Where does the difference go?',
      answer:
        'The diode drops more than a constant 0.5 V as the current rises to its peak, and the winding resistance of the transformer drops more as well. The conduction angle is also shorter than a half cycle, because the diode does not conduct until the secondary is above its drop.',
    },
  ],
  solution: [
    { do: 'seat', ref: 'D1', at: 'e1' },
    { do: 'seat', ref: 'R1', at: 'd5' },
    { do: 'lead', from: 'T1.S1', to: 'a1' },
    { do: 'lead', from: 'T1.S2', to: 'a9' },
    { do: 'lead', from: `${SCOPE}.CH1`, to: 'b1' },
    { do: 'lead', from: `${SCOPE}.CH2`, to: 'b5' },
    { do: 'lead', from: `${SCOPE}.CH1G`, to: 'b9' },
    { do: 'lead', from: `${SCOPE}.CH2G`, to: 'c9' },
    setScope('ch2On', true),
    ...mainsLeads,
    { do: 'set', ref: MAINS, key: 'output', value: true },
    setScope('timeDiv', MAINS_TIME_BASE),
    { do: 'record', task: 'sec-peak' },
    { do: 'record', task: 'piv' },
    ...readOutputSolution('ch2'),
  ],
};

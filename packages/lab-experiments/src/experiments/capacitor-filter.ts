import type { Experiment, SolutionStep, Step, Task } from '../types.ts';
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
  transformerSketch,
  transformerStart,
} from './rectKit.ts';

/** The load of the rectifier, the resistor in series with it, and the two capacitors: the reservoir and the one after the resistor. */
const LOAD = 1000;
const SERIES = 100;
const C1 = 470e-6;
const C2 = 100e-6;
const F = 100;

/** The peak the reservoir is charged to: the secondary's, less the two diodes of the bridge. */
const PEAK = `(${SECONDARY_PEAK} - 2 * ${DIODE_DROP})`;
/** The load the reservoir capacitor sees: the series resistor and the load, in series. */
const R1TOTAL = LOAD + SERIES;
const cap = (key: string): string => `cap('${key}',${PEAK},${R1TOTAL},${C1},${F})`;
const DC1 = cap('dc');
const sawrc = (key: string): string =>
  `sawrc('${key}',${cap('ripple')},${SERIES},${C2},${LOAD},${F})`;
const rcf = (key: string): string => `rcf('${key}',${SERIES},${C2},${LOAD},${F},${DC1})`;

const diagram = (() => {
  const s = transformerSketch('capacitor-filter', 'Bridge rectifier with a capacitor filter');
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
  s.part('c1', 'capacitor', { x: 720, y: 200 }, { capacitance: C1 }, 90);
  s.part('r1', 'resistor', { x: 1020, y: 200 }, { resistance: LOAD }, 90);
  s.part('c2', 'capacitor', { x: 920, y: 200 }, { capacitance: C2 }, 90);
  s.part('r2', 'resistor', { x: 800, y: 60 }, { resistance: SERIES }, 0);
  s.part('g1', 'ground', { x: 500, y: 380 });
  s.wire(s.t('v1', 'P'), s.t('k1', 'A1'), [
    { x: 100, y: 120 },
    { x: 200, y: 120 },
  ]);
  s.wire(s.t('v1', 'N'), s.t('k1', 'B1'), [
    { x: 100, y: 280 },
    { x: 200, y: 280 },
  ]);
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
  s.wire(s.t('d1', 'K'), s.t('d2', 'K'));
  // The plus of the bridge to the reservoir C1 and to R2, then on to C2 and the load R1.
  s.wire(s.t('d1', 'K'), s.t('r2', 'A'), [
    { x: 500, y: 100 },
    { x: 500, y: 60 },
  ]);
  s.wire(s.t('c1', 'A'), s.t('r2', 'A'), [{ x: 720, y: 60 }]);
  s.wire(s.t('r2', 'B'), s.t('c2', 'A'), [{ x: 920, y: 60 }]);
  s.wire(s.t('c2', 'A'), s.t('r1', 'A'), [
    { x: 920, y: 60 },
    { x: 1020, y: 60 },
  ]);
  // The minus: D3 and D4, the capacitors and the load, to the ground.
  s.wire(s.t('d3', 'A'), s.t('d4', 'A'));
  s.wire(s.t('d3', 'A'), s.t('g1', 'G'), [{ x: 480, y: 380 }]);
  s.wire(s.t('c1', 'B'), s.t('g1', 'G'), [{ x: 720, y: 380 }]);
  s.wire(s.t('c2', 'B'), s.t('g1', 'G'), [{ x: 920, y: 380 }]);
  s.wire(s.t('r1', 'B'), s.t('g1', 'G'), [{ x: 1020, y: 380 }]);
  return s.doc;
})();

const ground = 'R1.B';
const dcCoupled = (channel: 'ch1' | 'ch2') => [coupling(channel, 'dc'), mainsTimeBase()];
const acCoupled = (channel: 'ch1' | 'ch2') => [coupling(channel, 'ac'), mainsTimeBase()];
const setupDc = (channel: 'ch1' | 'ch2') =>
  `Set the time base to 10 ms a division and channel ${channel === 'ch1' ? 1 : 2} to DC coupling.`;
const setupAc = (channel: 'ch1' | 'ch2') =>
  `Set the time base to 10 ms a division and channel ${channel === 'ch1' ? 1 : 2} to AC coupling.`;

const tasks: Task[] = [
  // Without a capacitor: what the rectifier gives.
  waveTask({
    id: 'bare-dc',
    label: 'DC value of the output of the bridge, with no capacitor',
    channel: 'ch1',
    at: 'BR1.+',
    ground,
    quantity: 'mean',
    expected: `rect('bridge','dc',${SECONDARY_PEAK},${DIODE_DROP})`,
    unit: 'V',
    tolerance: { relative: 0.05 },
    requires: dcCoupled('ch1'),
    setup: setupDc('ch1'),
  }),
  waveTask({
    id: 'bare-ac',
    label: 'RMS value of the AC part of the output, with no capacitor',
    channel: 'ch1',
    at: 'BR1.+',
    ground,
    quantity: 'rms',
    expected: `rect('bridge','acrms',${SECONDARY_PEAK},${DIODE_DROP})`,
    unit: 'V',
    tolerance: { relative: 0.06 },
    requires: acCoupled('ch1'),
    setup: setupAc('ch1'),
  }),
  // With the reservoir capacitor C1.
  waveTask({
    id: 'c1-peak',
    label: 'Peak of the output with C1',
    channel: 'ch1',
    at: 'BR1.+',
    ground,
    quantity: 'max',
    expected: PEAK,
    unit: 'V',
    tolerance: { relative: 0.04 },
    requires: dcCoupled('ch1'),
    setup: setupDc('ch1'),
  }),
  waveTask({
    id: 'c1-dc',
    label: 'DC value of the output with C1',
    channel: 'ch1',
    at: 'BR1.+',
    ground,
    quantity: 'mean',
    expected: DC1,
    unit: 'V',
    tolerance: { relative: 0.04 },
    requires: dcCoupled('ch1'),
    setup: setupDc('ch1'),
  }),
  waveTask({
    id: 'c1-vpp',
    label: 'Ripple voltage with C1 (peak to peak)',
    channel: 'ch1',
    at: 'BR1.+',
    ground,
    quantity: 'vpp',
    expected: cap('ripple'),
    unit: 'V',
    tolerance: { relative: 0.2 },
    requires: acCoupled('ch1'),
    setup: setupAc('ch1'),
  }),
  waveTask({
    id: 'c1-ac',
    label: 'RMS value of the ripple with C1',
    channel: 'ch1',
    at: 'BR1.+',
    ground,
    quantity: 'rms',
    expected: cap('acrms'),
    unit: 'V',
    tolerance: { relative: 0.15 },
    requires: acCoupled('ch1'),
    setup: setupAc('ch1'),
  }),
  waveTask({
    id: 'c1-frequency',
    label: 'Frequency of the ripple',
    channel: 'ch1',
    at: 'BR1.+',
    ground,
    quantity: 'frequency',
    expected: String(F),
    unit: 'Hz',
    tolerance: { relative: 0.02 },
    requires: acCoupled('ch1'),
    setup: setupAc('ch1'),
  }),
  // After the series resistor and the second capacitor.
  waveTask({
    id: 'c2-dc',
    label: 'DC value of the output after the RC filter',
    channel: 'ch2',
    at: 'R1.A',
    ground,
    quantity: 'mean',
    expected: `${DC1} - ${rcf('drop')}`,
    unit: 'V',
    tolerance: { relative: 0.04 },
    requires: dcCoupled('ch2'),
    setup: setupDc('ch2'),
  }),
  waveTask({
    id: 'c2-vpp',
    label: 'Ripple voltage after the RC filter (peak to peak)',
    channel: 'ch2',
    at: 'R1.A',
    ground,
    quantity: 'vpp',
    // The reservoir's ripple as a saw-tooth of Vr, through the RC section (docs/AC_LAB.md).
    expected: sawrc('pp'),
    unit: 'V',
    tolerance: { relative: 0.15 },
    requires: acCoupled('ch2'),
    setup: setupAc('ch2'),
  }),
  waveTask({
    id: 'c2-ac',
    label: 'RMS value of the ripple after the RC filter',
    channel: 'ch2',
    at: 'R1.A',
    ground,
    quantity: 'rms',
    expected: sawrc('rms'),
    unit: 'V',
    tolerance: { relative: 0.1 },
    requires: acCoupled('ch2'),
    setup: setupAc('ch2'),
  }),
];

const readChecks = (ids: string[]) =>
  ({ kind: 'all', checks: ids.map((task) => ({ kind: 'recorded', task }) as const) }) as const;

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push the bridge rectifier BR1 into columns 1 to 4 (AC, +, AC, −), R2 from column 2 to 6 and R1 from column 6 to 10. Join column 4 to column 10 with a jumper.',
    why: 'The load R1 is behind a small resistor R2, which makes the RC filter of the last stage. The jumper brings the minus of the bridge to the bottom of the load.',
    hint: 'Type e1 for BR1, d2 for R2 and c6 for R1 in their hole fields, and add a lead from a4 to a10.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'partPlaced', ref: 'BR1', on: 'board' },
        { kind: 'partPlaced', ref: 'R2', on: 'board' },
        { kind: 'partPlaced', ref: 'R1', on: 'board' },
        { kind: 'joined', a: 'BR1.-', b: 'R1.B' },
        { kind: 'joined', a: 'BR1.+', b: 'R2.A' },
        { kind: 'joined', a: 'R2.B', b: 'R1.A' },
      ],
    },
  },
  {
    id: 'secondary',
    text: 'Join the two ends of the secondary of the transformer to the two AC pins of the bridge: S1 to column 1 and S2 to column 3.',
    why: 'The bridge works whichever way the AC is joined.',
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
    text: 'Put the probe of channel 1 on the plus of the bridge (column 2) and the probe of channel 2 on the load (column 6). Put both clips on the minus (column 4), and switch channel 2 on.',
    why: 'Channel 1 is before the series resistor and channel 2 after it, so that the two stages of the filter can be compared on one screen.',
    hint: 'Leads from OSC1.CH1 to b2, OSC1.CH2 to b6, OSC1.CH1G to c4 and OSC1.CH2G to d4.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'OSC1.CH1', b: 'BR1.+' },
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
    id: 'bare',
    text: 'With no capacitor yet, read the DC value of channel 1, and (AC coupled) the RMS value of the AC part.',
    why: 'This is the output of the bridge as it is: pulses 100 a second, with a ripple factor of 0.5. The capacitors will be judged against it.',
    done: readChecks(['bare-dc', 'bare-ac']),
  },
  {
    id: 'reservoir',
    text: 'Put C1 (470 µF) across the output of the bridge: its plus lead on column 2 and its minus lead on column 4. Read the peak and the DC value of channel 1 (DC coupled), then the ripple, peak to peak and RMS, and its frequency (AC coupled).',
    why: 'The capacitor charges to the peak of the pulse, and gives the load current between pulses, so the output falls only a little before the next pulse comes. What is left is the ripple, a saw-tooth at 100 Hz. The capacitor is polarised: its plus lead goes to the more positive point.',
    hint: 'Leads from C1.+ to a2 and C1.- to b4. The ripple is I / (f C) for a load current I, a supply frequency f and a capacitance C.',
    done: readChecks(['c1-peak', 'c1-dc', 'c1-vpp', 'c1-ac', 'c1-frequency']),
  },
  {
    id: 'rc-stage',
    text: 'Put C2 (100 µF) across the load, its plus lead on column 6 and its minus lead on column 10, and read channel 2: the DC value (DC coupled), then the ripple, peak to peak and RMS (AC coupled).',
    why: 'R2 and C2 form a low pass filter for the ripple. At 100 Hz C2 has a reactance of 16 Ω against the 100 Ω of R2, so most of what is left of the ripple is not passed on. The DC value drops by what R2 drops.',
    hint: 'Leads from C2.+ to a6 and C2.- to b10.',
    done: readChecks(['c2-dc', 'c2-vpp', 'c2-ac']),
  },
];

const solution: SolutionStep[] = [
  { do: 'seat', ref: 'BR1', at: 'e1' },
  { do: 'seat', ref: 'R2', at: 'd2' },
  { do: 'seat', ref: 'R1', at: 'c6' },
  { do: 'lead', from: 'a4', to: 'a10' },
  { do: 'lead', from: 'T1.S1', to: 'a1' },
  { do: 'lead', from: 'T1.S2', to: 'a3' },
  { do: 'lead', from: `${SCOPE}.CH1`, to: 'b2' },
  { do: 'lead', from: `${SCOPE}.CH2`, to: 'b6' },
  { do: 'lead', from: `${SCOPE}.CH1G`, to: 'c4' },
  { do: 'lead', from: `${SCOPE}.CH2G`, to: 'd4' },
  setScope('ch2On', true),
  ...mainsLeads,
  { do: 'set', ref: MAINS, key: 'output', value: true },
  setScope('timeDiv', MAINS_TIME_BASE),
  setScope('ch1Coupling', 'dc'),
  { do: 'record', task: 'bare-dc' },
  setScope('ch1Coupling', 'ac'),
  { do: 'record', task: 'bare-ac' },
  { do: 'lead', from: 'C1.+', to: 'a2' },
  { do: 'lead', from: 'C1.-', to: 'b4' },
  setScope('ch1Coupling', 'dc'),
  { do: 'record', task: 'c1-peak' },
  { do: 'record', task: 'c1-dc' },
  setScope('ch1Coupling', 'ac'),
  { do: 'record', task: 'c1-vpp' },
  { do: 'record', task: 'c1-ac' },
  { do: 'record', task: 'c1-frequency' },
  { do: 'lead', from: 'C2.+', to: 'a6' },
  { do: 'lead', from: 'C2.-', to: 'b10' },
  setScope('ch2Coupling', 'dc'),
  { do: 'record', task: 'c2-dc' },
  setScope('ch2Coupling', 'ac'),
  { do: 'record', task: 'c2-vpp' },
  { do: 'record', task: 'c2-ac' },
];

export const capacitorFilter: Experiment = {
  slug: 'capacitor-filter',
  title: 'Bridge rectifier with a capacitor filter',
  group: 'ac',
  level: 3,
  minutes: 60,
  objective:
    'Smooth the output of a bridge rectifier with a reservoir capacitor, then with an RC filter, and measure with the oscilloscope the DC value, the ripple voltage and its frequency at each stage. Compare the ripple with the I / (f C) rule and the ripple factor with that of the bare rectifier.',
  theory: [
    {
      kind: 'p',
      text: 'A capacitor across the output of a rectifier charges to the peak of each pulse. Between pulses the diodes are off and the capacitor alone supplies the load, so its voltage falls along an exponential, nearly a straight line for a small fall, until the next pulse takes it up to the peak again. The output is a DC voltage with a saw-tooth ripple on it, at the frequency of the pulses.',
    },
    {
      kind: 'math',
      latex:
        'V_r \\approx \\dfrac{I_{dc}}{f\\,C}, \\quad V_{dc} \\approx V_{peak} - \\dfrac{V_r}{2}, \\quad V_{ac,rms} = \\dfrac{V_r}{2\\sqrt{3}}, \\quad \\gamma = \\dfrac{V_{ac,rms}}{V_{dc}}',
    },
    {
      kind: 'p',
      text: 'Here f is the frequency of the pulses, 100 Hz for the bridge. A larger capacitor or a smaller load current gives a smaller ripple. The diodes conduct only in the short time in which the pulse is above the capacitor’s voltage, so they carry the whole charge of the cycle in a short burst, many times the load current, and the winding resistance of the transformer drops a little of the peak because of it.',
    },
    {
      kind: 'p',
      text: 'A resistor and a second capacitor behind the first form a low pass filter. For the ripple, at the pulse frequency, it divides by the impedance of the capacitor against the resistor; for the DC value, it drops I R across the resistor. With R₂C₂ equal to the period of the ripple the section is nearly an integrator: it turns the ramps of the saw-tooth into curves, and the ripple that is left is V_r T / (8 R₂ C₂) of the saw-tooth’s height, a little over an eighth of it.',
    },
  ],
  requires: {
    parts: [
      'Transformer 230 V / 12 V',
      'Bridge rectifier',
      'Resistor 1 kΩ',
      'Resistor 100 Ω',
      'Electrolytic capacitor 470 µF',
      'Electrolytic capacitor 100 µF',
    ],
    instruments: ['Mains supply', 'Oscilloscope'],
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
    'C1.A': 'C1.+',
    'C1.B': 'C1.-',
    'C2.A': 'C2.+',
    'C2.B': 'C2.-',
  },
  start: [
    mainsStart,
    { do: 'instrument', type: 'scope', ref: SCOPE },
    transformerStart,
    { do: 'part', type: 'bridge-rectifier', ref: 'BR1', x: -250, y: 130 },
    { do: 'part', type: 'resistor', ref: 'R2', x: -200, y: 130, set: { resistance: SERIES } },
    { do: 'part', type: 'resistor', ref: 'R1', x: -200, y: 230, set: { resistance: LOAD } },
    {
      do: 'part',
      type: 'capacitor-electrolytic',
      ref: 'C1',
      x: -250,
      y: 230,
      set: { capacitance: C1, voltageRating: 35 },
    },
    {
      do: 'part',
      type: 'capacitor-electrolytic',
      ref: 'C2',
      x: -150,
      y: 230,
      set: { capacitance: C2, voltageRating: 35 },
    },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'The bare rectifier and the reservoir capacitor',
      columns: [
        { id: 'dc', label: 'DC value', unit: 'V' },
        { id: 'ac', label: 'RMS of the ripple', unit: 'V' },
        { id: 'ripple', label: 'Ripple factor' },
      ],
      rows: [
        {
          label: 'No capacitor',
          cells: {
            dc: { kind: 'task', task: 'bare-dc' },
            ac: { kind: 'task', task: 'bare-ac' },
            ripple: { kind: 'formula', formula: 'ac / dc', unit: '', digits: 3 },
          },
        },
        {
          label: 'C1 = 470 µF',
          cells: {
            dc: { kind: 'task', task: 'c1-dc' },
            ac: { kind: 'task', task: 'c1-ac' },
            ripple: { kind: 'formula', formula: 'ac / dc', unit: '', digits: 3 },
          },
        },
        {
          label: 'C1, expected',
          cells: {
            dc: { kind: 'expected', task: 'c1-dc' },
            ac: { kind: 'expected', task: 'c1-ac' },
            ripple: { kind: 'formula', formula: 'ac / dc', unit: '', digits: 3 },
          },
        },
      ],
    },
    {
      title: 'Ripple with C1, and the rule I / (f C)',
      columns: [
        { id: 'peak', label: 'Peak', unit: 'V' },
        { id: 'dc', label: 'DC value', unit: 'V' },
        { id: 'vpp', label: 'Ripple, peak to peak', unit: 'V' },
        { id: 'rule', label: 'I / (f C)', unit: 'V' },
        { id: 'f', label: 'Ripple frequency', unit: 'Hz' },
      ],
      rows: [
        {
          label: 'Readings',
          cells: {
            peak: { kind: 'task', task: 'c1-peak' },
            dc: { kind: 'task', task: 'c1-dc' },
            vpp: { kind: 'task', task: 'c1-vpp' },
            rule: {
              kind: 'formula',
              formula:
                "dc / (part('R1','resistance') + part('R2','resistance')) / (t('c1-frequency') * part('C1','capacitance'))",
              unit: 'V',
            },
            f: { kind: 'task', task: 'c1-frequency' },
          },
        },
        {
          label: 'Expected',
          cells: {
            peak: { kind: 'expected', task: 'c1-peak' },
            dc: { kind: 'expected', task: 'c1-dc' },
            vpp: { kind: 'expected', task: 'c1-vpp' },
            rule: {
              kind: 'formula',
              formula:
                "dc / (part('R1','resistance') + part('R2','resistance')) / (e('c1-frequency') * part('C1','capacitance'))",
              unit: 'V',
            },
            f: { kind: 'expected', task: 'c1-frequency' },
          },
        },
      ],
    },
    {
      title: 'After the RC filter',
      columns: [
        { id: 'dc', label: 'DC value', unit: 'V' },
        { id: 'vpp', label: 'Ripple, peak to peak', unit: 'V' },
        { id: 'ac', label: 'RMS of the ripple', unit: 'V' },
        { id: 'ripple', label: 'Ripple factor' },
      ],
      rows: [
        {
          label: 'Measured',
          cells: {
            dc: { kind: 'task', task: 'c2-dc' },
            vpp: { kind: 'task', task: 'c2-vpp' },
            ac: { kind: 'task', task: 'c2-ac' },
            ripple: { kind: 'formula', formula: 'ac / dc', unit: '', digits: 3 },
          },
        },
        {
          label: 'Expected',
          cells: {
            dc: { kind: 'expected', task: 'c2-dc' },
            vpp: { kind: 'expected', task: 'c2-vpp' },
            ac: { kind: 'expected', task: 'c2-ac' },
            ripple: { kind: 'formula', formula: 'ac / dc', unit: '', digits: 3 },
          },
        },
        {
          label: 'Ripple, filter over C1',
          cells: {
            vpp: { kind: 'formula', formula: "t('c2-vpp') / t('c1-vpp')", unit: '', digits: 3 },
          },
        },
      ],
    },
  ],
  expectedObservations: [
    'Without a capacitor, the output has its pulses down to zero, 100 a second: a ripple factor of 0.5.',
    'With C1 the output is held near its peak, 15.4 V, and the pulses become a small saw-tooth of about 0.3 V peak to peak, 100 a second. The ripple factor falls from 0.5 to about 0.01.',
    'The DC value is below the peak by half the ripple, and a little lower again because the winding resistance drops some of the peak during the short bursts in which the diodes conduct.',
    'After R2 and C2 the ripple is about 30 mV peak to peak: an eighth of what it was, and rounded instead of a saw-tooth. The DC value is lower by the drop in R2, about 1.4 V.',
  ],
  equations: [
    { label: 'Ripple, rule of thumb', latex: 'V_r = I_{dc} / (f\\,C)' },
    {
      label: 'Ripple, from the discharge',
      latex: 'V_r = V_{peak}\\left(1 - e^{-(T - t_c)/(R C)}\\right)',
    },
    { label: 'DC value', latex: 'V_{dc} = V_{peak} - V_r / 2' },
    { label: 'RMS of the ripple', latex: 'V_{ac} = V_r / (2\\sqrt{3})' },
    { label: 'Ripple factor', latex: '\\gamma = V_{ac} / V_{dc}' },
    {
      label: 'Ripple after the RC section, when R₂C₂ is about T',
      latex: 'V_{r2} \\approx \\dfrac{V_r\\,T}{8\\,R_2 C_2}',
    },
    { label: 'DC drop in the filter resistor', latex: 'V_{drop} = I_{dc}\\,R_2' },
  ],
  analysis: [
    {
      kind: 'p',
      text: 'The first table shows what the capacitor does for the ripple factor: from 0.5 to a few hundredths. The second compares the ripple you read with I / (f C), where I is the DC value over the total load. The rule gives slightly more than the exact value, which has the time the diodes conduct taken out of the discharge.',
    },
    {
      kind: 'p',
      text: 'The third table gives what the RC section does: the ripple is cut to about V_r T / (8 R₂ C₂), and the DC value by the drop in R2. Raise R2 or C2 and the ripple falls further, and the DC value with it.',
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'Why is the ripple less with a larger capacitor or a lighter load?',
      answer:
        'The capacitor gives the load a current I for the time between pulses, 1 / f, and loses a charge I / f, so its voltage falls by I / (f C). A larger C or a smaller I gives less fall.',
    },
    {
      id: 'q2',
      text: 'The ripple frequency is 100 Hz. What would it be with a half-wave rectifier, and what would that do to the ripple?',
      answer:
        '50 Hz. The capacitor has twice as long to discharge between pulses, so the ripple is twice as large for the same capacitor and load.',
    },
    {
      id: 'q3',
      text: 'The diodes conduct for a small part of each cycle. What does that mean for the diodes and the transformer?',
      answer:
        'The charge for the whole cycle goes through them in that short time, so the peak current is many times the load current. The diodes must be rated for it, the transformer winding drops more because of it, and the heating is greater than the DC current suggests.',
    },
    {
      id: 'q4',
      text: 'What does R2 do, and what would happen with a larger C2 in its place?',
      answer:
        'R2 and C2 are a low pass filter, so the ripple is divided by about X_C / R2 at 100 Hz. A larger C2 has less reactance and divides it further, at the cost of a longer charging time at switch-on and a larger current in the diodes. A larger R2 does the same at the cost of a larger DC drop.',
    },
  ],
  solution,
};

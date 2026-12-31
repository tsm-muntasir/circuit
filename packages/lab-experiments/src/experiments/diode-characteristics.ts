import { Sketch } from '../sketch.ts';
import type { Experiment, Step, Task } from '../types.ts';
import { partIs, psuAt, psuOn, recorded, setPsu, voltageTask, within } from './anaKit.ts';

const SUPPLIES = [1, 2, 5, 10] as const;
/** The multimeter's 10 megohm, which the closed form takes across a part that it is joined to. */
const METER = 1e7;
/** On its 400 mV range, where a reading of 77 mV is made, the multimeter is 1 GΩ across what it measures. */
const METER_LOW = 1e9;

const diagram = (() => {
  const s = new Sketch('diode-characteristics', 'A diode and a resistor on a supply');
  s.part('v1', 'dc_voltage', { x: 100, y: 200 }, { voltage: 5 }, 90);
  s.part('r1', 'resistor', { x: 240, y: 120 }, { resistance: 1000 }, 0);
  s.part(
    'd1',
    'diode',
    { x: 380, y: 200 },
    { saturationCurrent: 2.52e-9, emissionCoefficient: 1.752 },
    90,
  );
  s.part('g1', 'ground', { x: 100, y: 320 });
  s.part('g2', 'ground', { x: 380, y: 320 });
  s.wire(s.t('v1', 'P'), s.t('r1', 'A'), [{ x: 100, y: 120 }]);
  s.wire(s.t('r1', 'B'), s.t('d1', 'A'), [{ x: 380, y: 120 }]);
  s.wire(s.t('d1', 'K'), s.t('g2', 'G'));
  s.wire(s.t('v1', 'N'), s.t('g1', 'G'));
  return s.doc;
})();

const loop = (key: string, supply: string, r = "part('R1','resistance')"): string =>
  `dloop('${key}',part('D1','model'),${supply},${r},${METER})`;

const forward: Task[] = SUPPLIES.flatMap((volts) => [
  voltageTask({
    id: `vd-${volts}`,
    label: `Voltage across D1 with the supply at ${volts} V`,
    meter: 'DMM1',
    plus: 'D1.A',
    minus: 'D1.K',
    expected: loop('vd', String(volts)),
    tolerance: within(0.02, 0.003),
    requires: [psuAt('PSU1', volts)],
    setup: `Set the supply to ${volts} V.`,
  }),
  voltageTask({
    id: `vr-${volts}`,
    label: `Voltage across R1 with the supply at ${volts} V`,
    meter: 'DMM2',
    plus: 'R1.A',
    minus: 'R1.B',
    expected: loop('vr', String(volts)),
    tolerance: within(0.02, 0.003),
    requires: [psuAt('PSU1', volts)],
    setup: `Set the supply to ${volts} V.`,
  }),
]);

const other: Task[] = [
  voltageTask({
    id: 'vd-other',
    label: 'Voltage across D1 with the other diode, 1N4007, and the supply at 3 V',
    meter: 'DMM1',
    plus: 'D1.A',
    minus: 'D1.K',
    expected: loop('vd', "part('PSU1','voltage')"),
    tolerance: within(0.02, 0.003),
    requires: [psuAt('PSU1', 3), { kind: 'partIs', ref: 'D1', key: 'model', value: '1N4007' }],
    setup: 'Set the supply to 3 V and the model of D1 to 1N4007.',
  }),
  voltageTask({
    id: 'vr-other',
    label: 'Voltage across R1 with the other diode, 1N4007, and the supply at 3 V',
    meter: 'DMM2',
    plus: 'R1.A',
    minus: 'R1.B',
    expected: loop('vr', "part('PSU1','voltage')"),
    tolerance: within(0.02, 0.003),
    requires: [psuAt('PSU1', 3), { kind: 'partIs', ref: 'D1', key: 'model', value: '1N4007' }],
    setup: 'Set the supply to 3 V and the model of D1 to 1N4007.',
  }),
  voltageTask({
    id: 'vr-reverse',
    label: 'Voltage across the 1 MΩ resistor with the diode reversed and the supply at 10 V',
    meter: 'DMM2',
    plus: 'R1.B',
    minus: 'R1.A',
    expected: `dloop('vr',part('D1','model'),-10,1/(1/part('R1','resistance')+1/${METER_LOW}),0)`,
    tolerance: within(0.1, 0.0005),
    requires: [psuAt('PSU1', 10), partIs('R1', 'resistance', 1e6)],
    setup:
      'Set R1 to 1 MΩ and the supply to 10 V, with the supply the other way round and DMM1 taken off the diode.',
    unit: 'V',
  }),
];

const tasks: Task[] = [...forward, ...other];

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push R1 (1 kΩ) into the breadboard from column 1 to column 5, and the diode D1 from column 5 to column 9, with its band (the cathode) on column 9.',
    why: 'The diode conducts from its anode to its cathode, the end with the band. The resistor limits the current: without it the diode would take as much as the supply can give.',
    hint: 'Type a1 for R1 and b5 for D1 in their hole fields.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'partPlaced', ref: 'R1', on: 'board' },
        { kind: 'partPlaced', ref: 'D1', on: 'board' },
        { kind: 'joined', a: 'R1.B', b: 'D1.A' },
      ],
    },
  },
  {
    id: 'supply',
    text: 'Join the plus of the supply to R1 (column 1) and its minus to the cathode of D1 (column 9). Switch the supply on.',
    why: 'The plus goes to the anode side, through the resistor: the diode is forward biased.',
    hint: 'Leads from PSU1.POS to c1 and PSU1.NEG to c9.',
    done: {
      kind: 'all',
      checks: [
        // The supply is turned round in the last step, so what stays true is that it is on and joined to the circuit at both ends.
        { kind: 'outputEnabled', instrument: 'PSU1' },
      ],
    },
  },
  {
    id: 'meters',
    text: 'Join DMM1 across the diode (VΩ to column 5, COM to column 9) and DMM2 across R1 (VΩ to column 1, COM to column 5), both on DC volts.',
    why: 'The voltage across R1 over its resistance is the current in the loop, which is the current in the diode: two voltmeters give the whole characteristic.',
    hint: 'Leads from DMM1.VΩ to d5, DMM1.COM to d9, DMM2.VΩ to d1 and DMM2.COM to e5.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'DMM2.VΩ', b: 'R1.A' },
        { kind: 'joined', a: 'DMM2.COM', b: 'R1.B' },
        { kind: 'meterMode', instrument: 'DMM1', mode: 'vdc' },
        { kind: 'meterMode', instrument: 'DMM2', mode: 'vdc' },
      ],
    },
  },
  {
    id: 'forward',
    text: 'Set the supply to 1 V, 2 V, 5 V and 10 V in turn and read the voltage across the diode and across R1 at each.',
    why: 'The current in the diode rises a hundredfold while its voltage changes by a few tenths of a volt: that is the exponential of the Shockley equation, and why a diode is said to have a drop.',
    done: recorded(SUPPLIES.flatMap((v) => [`vd-${v}`, `vr-${v}`])),
  },
  {
    id: 'other',
    text: 'Change the model of D1 to 1N4007 and the supply to 3 V, and read the same two voltages again.',
    why: 'A different diode has a different saturation current and ideality factor, and so a different drop for the same current. The reading is checked against the equation with the values you have set.',
    done: recorded(['vd-other', 'vr-other']),
  },
  {
    id: 'reverse',
    text: 'Take DMM1 off the diode, turn the supply round (plus to column 9, minus to column 1 through R1’s end), set R1 to 1 MΩ and the supply to 10 V, and read the voltage across R1.',
    why: 'Reversed, the diode has only its leakage to pass: a few tens of nanoamperes. A 1 MΩ resistor turns that into a voltage that a multimeter can read. A voltmeter across the diode would pass more than the diode does, which is why it is taken away.',
    hint: 'Remove the leads of DMM1 and of the supply, then add PSU1.POS to c9 and PSU1.NEG to c1, and change R1 in its properties.',
    done: recorded(['vr-reverse']),
  },
];

export const diodeCharacteristics: Experiment = {
  slug: 'diode-characteristics',
  title: 'Diode V-I characteristics: forward and reverse bias',
  group: 'electronics',
  level: 2,
  minutes: 45,
  objective:
    'Measure the current and the voltage of a silicon diode at several points of its forward characteristic, find how its drop changes with the current and with the diode, and measure its leakage when it is reverse biased. Compare each reading with the Shockley equation solved for the loop.',
  theory: [
    {
      kind: 'p',
      text: 'The current in a junction diode is I = I_s (e^{V / (n V_T)} − 1), with I_s the saturation current, n the ideality factor and V_T = kT/q = 25.9 mV at 300 K. Forward, it grows by a factor of 10 for each n V_T ln 10 = 60 mV × n of voltage; reverse, it is −I_s and nothing more. In series with a resistor R across a supply V_S the diode takes the current at which the two voltages add up: V_S = V_D + I R, and a series resistance r_s inside the diode adds I r_s to V_D.',
    },
    {
      kind: 'math',
      latex:
        'I = I_s\\left(e^{V_D/(nV_T)} - 1\\right), \\quad V_D = nV_T\\ln\\left(\\dfrac{I}{I_s} + 1\\right) + I r_s, \\quad r_d = \\dfrac{nV_T}{I}',
    },
    {
      kind: 'p',
      text: 'The loop has an exact solution in the Lambert W function, and the readings are checked against it, not against the simulator’s own iteration. A multimeter on DC volts is 10 MΩ across what it is joined to, which is nothing in the forward loop and a great deal in the reverse one: the closed form includes it (1 GΩ on the 400 mV range, 10 MΩ on the others).',
    },
  ],
  requires: {
    parts: ['Resistor 1 kΩ (and 1 MΩ)', 'Diode 1N4148', 'Diode 1N4007'],
    instruments: ['DC power supply', 'Multimeter (2)'],
  },
  diagram,
  reference: 'topology',
  // The experiment turns the supply round on purpose, which the comparison with the circuit as drawn would call a mistake.
  compare: false,
  bench: { V1: 'PSU1' },
  start: [
    { do: 'instrument', type: 'psu', ref: 'PSU1' },
    { do: 'instrument', type: 'dmm', ref: 'DMM1' },
    { do: 'instrument', type: 'dmm', ref: 'DMM2' },
    { do: 'part', type: 'resistor', ref: 'R1', x: -300, y: 130, set: { resistance: 1000 } },
    { do: 'part', type: 'diode', ref: 'D1', x: -230, y: 130, set: { model: '1N4148' } },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'Forward characteristic of D1',
      columns: [
        { id: 'v', label: 'Supply', unit: 'V' },
        { id: 'vd', label: 'Across the diode', unit: 'V' },
        { id: 'vr', label: 'Across R1', unit: 'V' },
        { id: 'i', label: 'Current, V(R1) / R1', unit: 'A' },
        { id: 've', label: 'Expected across the diode', unit: 'V' },
      ],
      rows: SUPPLIES.map((v) => ({
        label: `${v} V`,
        cells: {
          v: { kind: 'text', text: String(v) },
          vd: { kind: 'task', task: `vd-${v}` },
          vr: { kind: 'task', task: `vr-${v}` },
          i: { kind: 'formula', formula: "vr / part('R1','resistance')", unit: 'A', digits: 4 },
          ve: { kind: 'expected', task: `vd-${v}` },
        },
      })),
    },
    {
      title: 'The slope of the characteristic',
      columns: [
        { id: 'n', label: 'Ideality factor from 2 V and 10 V', unit: '' },
        { id: 'ne', label: 'Of the model', unit: '' },
        { id: 'rd', label: 'Dynamic resistance at 10 V', unit: 'Ω' },
      ],
      rows: [
        {
          label: 'Readings',
          cells: {
            n: {
              kind: 'formula',
              formula:
                "(t('vd-10') - t('vd-2')) / (0.025852 * ln((t('vr-10') / part('R1','resistance')) / (t('vr-2') / part('R1','resistance'))))",
              unit: '',
              digits: 3,
            },
            ne: {
              kind: 'formula',
              formula: "(e('vd-10') - e('vd-2')) / (0.025852 * ln(e('vr-10') / e('vr-2')))",
              unit: '',
              digits: 3,
            },
            rd: {
              kind: 'formula',
              formula:
                "(t('vd-10') - t('vd-5')) / ((t('vr-10') - t('vr-5')) / part('R1','resistance'))",
              unit: 'Ω',
              digits: 3,
            },
          },
        },
      ],
    },
  ],
  expectedObservations: [
    'With the supply at 1 V the diode has about 0.45 V across it and the current is half a milliampere; at 10 V it has 0.7 V and about 9 mA. The supply has gone up by a factor of 10 and the diode’s voltage by a factor of 1.6.',
    'The ideality factor from two points is that of the model, 1.75 for the 1N4148 (the series resistance of 0.57 Ω lowers the dynamic resistance at 10 mA a little).',
    'The 1N4007 has a lower drop than the 1N4148 for the same current: n = 1.45 against 1.75.',
    'Reversed, 10 V across a 1 MΩ resistor and the diode puts about 70 mV across the resistor: the diode passes 77 nA, its saturation current, and nothing more.',
  ],
  equations: [
    { label: 'Shockley equation', latex: 'I = I_s\\left(e^{V_D/(nV_T)} - 1\\right)' },
    { label: 'Loop with a resistor', latex: 'V_S = V_D + I R' },
    {
      label: 'Exact current (Lambert W)',
      latex:
        'I = \\dfrac{nV_T}{R}\\,W\\!\\left(\\dfrac{I_s R}{nV_T}e^{(V_S + I_s R)/(nV_T)}\\right) - I_s',
    },
    {
      label: 'Ideality factor from two points',
      latex: 'n = \\dfrac{V_2 - V_1}{V_T \\ln(I_2/I_1)}',
    },
    { label: 'Dynamic resistance', latex: 'r_d = \\dfrac{nV_T}{I}' },
  ],
  analysis: [
    {
      kind: 'p',
      text: 'The first table gives the current in the diode as the voltage across R1 over its value, which is the way a current is measured with no ammeter in the loop. The second takes the ideality factor from two readings and from the model: they agree when the series resistance of the diode, which adds I r_s to the voltage, is small, and they part a little at 10 mA.',
    },
    {
      kind: 'p',
      text: 'Change R1 and the supply and read again: the expected values follow the values you set. A larger R gives a smaller current and a smaller drop, but only by n V_T ln of the ratio of the currents: the drop is nearly constant.',
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'Why does the voltage across a forward-biased diode change so little when the current changes a hundredfold?',
      answer:
        'The current depends exponentially on the voltage: a factor of 10 in current takes n × 60 mV. The voltage is the logarithm of the current, which changes slowly.',
    },
    {
      id: 'q2',
      text: 'The diode’s drop is about 0.7 V. Why was it 0.45 V with the supply at 1 V?',
      answer:
        'The 0.7 V is the drop at several milliamperes. At 0.5 mA the logarithm is smaller: the drop is n V_T ln(I / I_s), lower by 0.1 V or more for a tenth of the current.',
    },
    {
      id: 'q3',
      text: 'Why is the diode’s reverse current not read with a voltmeter across the diode?',
      answer:
        'The leakage is tens of nanoamperes and the meter takes 10 MΩ: at 10 V that is a microampere, many times more than the diode passes. The meter would be measuring itself.',
    },
  ],
  solution: [
    { do: 'seat', ref: 'R1', at: 'a1' },
    { do: 'seat', ref: 'D1', at: 'b5' },
    { do: 'lead', from: 'PSU1.POS', to: 'c1' },
    { do: 'lead', from: 'PSU1.NEG', to: 'c9' },
    ...psuOn('PSU1'),
    { do: 'lead', from: 'DMM1.VΩ', to: 'd5' },
    { do: 'lead', from: 'DMM1.COM', to: 'd9' },
    { do: 'set', ref: 'DMM1', key: 'mode', value: 'vdc' },
    { do: 'lead', from: 'DMM2.VΩ', to: 'd1' },
    { do: 'lead', from: 'DMM2.COM', to: 'e5' },
    { do: 'set', ref: 'DMM2', key: 'mode', value: 'vdc' },
    ...SUPPLIES.flatMap((v) => [
      setPsu('PSU1', v),
      { do: 'record', task: `vd-${v}` } as const,
      { do: 'record', task: `vr-${v}` } as const,
    ]),
    { do: 'set', ref: 'D1', key: 'model', value: '1N4007' },
    setPsu('PSU1', 3),
    { do: 'record', task: 'vd-other' },
    { do: 'record', task: 'vr-other' },
    { do: 'unlead', from: 'DMM1.VΩ', to: 'd5' },
    { do: 'unlead', from: 'DMM1.COM', to: 'd9' },
    { do: 'unlead', from: 'PSU1.POS', to: 'c1' },
    { do: 'unlead', from: 'PSU1.NEG', to: 'c9' },
    { do: 'lead', from: 'PSU1.POS', to: 'c9' },
    { do: 'lead', from: 'PSU1.NEG', to: 'c1' },
    { do: 'set', ref: 'R1', key: 'resistance', value: 1e6 },
    setPsu('PSU1', 10),
    { do: 'record', task: 'vr-reverse' },
  ],
};

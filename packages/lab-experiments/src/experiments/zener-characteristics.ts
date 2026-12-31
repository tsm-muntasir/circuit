import { Sketch } from '../sketch.ts';
import type { Experiment, Step, Task } from '../types.ts';
import { psuAt, psuOn, recorded, setPsu, voltageTask, within } from './anaKit.ts';

const SUPPLIES = [3, 5, 6, 9, 15] as const;
const METER = 1e7;

const diagram = (() => {
  const s = new Sketch('zener-characteristics', 'A Zener diode and a resistor on a supply');
  s.part('v1', 'dc_voltage', { x: 100, y: 200 }, { voltage: 9 }, 90);
  s.part('r1', 'resistor', { x: 240, y: 120 }, { resistance: 330 }, 180);
  s.part('dz1', 'zener', { x: 380, y: 200 }, { breakdownVoltage: 5.1 }, 90);
  s.part('g1', 'ground', { x: 100, y: 320 });
  s.part('g2', 'ground', { x: 380, y: 320 });
  s.wire(s.t('v1', 'P'), s.t('r1', 'B'), [{ x: 100, y: 120 }]);
  s.wire(s.t('r1', 'A'), s.t('dz1', 'K'), [{ x: 380, y: 120 }]);
  s.wire(s.t('dz1', 'A'), s.t('g2', 'G'));
  s.wire(s.t('v1', 'N'), s.t('g1', 'G'));
  return s.doc;
})();

const loop = (key: string, supply: string): string =>
  `zloop('${key}',part('DZ1','breakdownVoltage'),${supply},part('R1','resistance'),${METER})`;

const sweep: Task[] = SUPPLIES.flatMap((v) => [
  voltageTask({
    id: `vz-${v}`,
    label: `Voltage across the Zener diode with the supply at ${v} V`,
    meter: 'DMM1',
    plus: 'DZ1.K',
    minus: 'DZ1.A',
    expected: loop('v', String(v)),
    tolerance: within(0.02, 0.005),
    requires: [psuAt('PSU1', v)],
    setup: `Set the supply to ${v} V.`,
  }),
  voltageTask({
    id: `vr-${v}`,
    label: `Voltage across R1 with the supply at ${v} V`,
    meter: 'DMM2',
    plus: 'R1.B',
    minus: 'R1.A',
    expected: loop('vr', String(v)),
    tolerance: within(0.02, 0.005),
    requires: [psuAt('PSU1', v)],
    setup: `Set the supply to ${v} V.`,
  }),
]);

const other: Task[] = [
  voltageTask({
    id: 'vz-other',
    label: 'Voltage across the Zener diode with its voltage set to 6.8 V and the supply at 12 V',
    meter: 'DMM1',
    plus: 'DZ1.K',
    minus: 'DZ1.A',
    expected: loop('v', "part('PSU1','voltage')"),
    tolerance: within(0.02, 0.005),
    requires: [
      psuAt('PSU1', 12),
      { kind: 'partValue', ref: 'DZ1', key: 'breakdownVoltage', within: [6.79, 6.81] },
    ],
    setup: 'Set the breakdown voltage of DZ1 to 6.8 V and the supply to 12 V.',
  }),
  voltageTask({
    id: 'vr-other',
    label: 'Voltage across R1 with its voltage set to 6.8 V and the supply at 12 V',
    meter: 'DMM2',
    plus: 'R1.B',
    minus: 'R1.A',
    expected: loop('vr', "part('PSU1','voltage')"),
    tolerance: within(0.02, 0.005),
    requires: [
      psuAt('PSU1', 12),
      { kind: 'partValue', ref: 'DZ1', key: 'breakdownVoltage', within: [6.79, 6.81] },
    ],
    setup: 'Set the breakdown voltage of DZ1 to 6.8 V and the supply to 12 V.',
  }),
];

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push the Zener diode DZ1 (5.1 V) into the breadboard from column 5 (anode) to column 9 (cathode, the band), and R1 (330 Ω) from column 9 to column 13.',
    why: 'A Zener diode is used reversed: the cathode is on the positive side. Forward it is an ordinary diode; reversed it breaks down at its Zener voltage and holds that voltage across itself.',
    hint: 'Type b5 for DZ1 and a9 for R1.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'partPlaced', ref: 'DZ1', on: 'board' },
        { kind: 'partPlaced', ref: 'R1', on: 'board' },
        { kind: 'joined', a: 'DZ1.K', b: 'R1.A' },
      ],
    },
  },
  {
    id: 'supply',
    text: 'Join the plus of the supply to R1 (column 13) and its minus to the anode of DZ1 (column 5). Switch the supply on.',
    why: 'The current goes from the plus through R1 into the cathode of the Zener diode: the diode is reverse biased.',
    hint: 'Leads from PSU1.POS to c13 and PSU1.NEG to c5.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'PSU1.POS', b: 'R1.B' },
        { kind: 'joined', a: 'PSU1.NEG', b: 'DZ1.A' },
        { kind: 'outputEnabled', instrument: 'PSU1' },
      ],
    },
  },
  {
    id: 'meters',
    text: 'Join DMM1 across the Zener diode (VΩ to column 9, COM to column 5) and DMM2 across R1 (VΩ to column 13, COM to column 9), on DC volts.',
    why: 'The voltage across R1 over its resistance is the current in the diode, as in the diode experiment.',
    hint: 'Leads from DMM1.VΩ to d9, DMM1.COM to d5, DMM2.VΩ to d13 and DMM2.COM to e9.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'DMM1.VΩ', b: 'DZ1.K' },
        { kind: 'joined', a: 'DMM1.COM', b: 'DZ1.A' },
        { kind: 'joined', a: 'DMM2.VΩ', b: 'R1.B' },
        { kind: 'joined', a: 'DMM2.COM', b: 'R1.A' },
        { kind: 'meterMode', instrument: 'DMM1', mode: 'vdc' },
        { kind: 'meterMode', instrument: 'DMM2', mode: 'vdc' },
      ],
    },
  },
  {
    id: 'sweep',
    text: 'Set the supply to 3, 5, 6, 9 and 15 V in turn and read the voltage across the Zener diode and across R1 at each.',
    why: 'Below the Zener voltage the diode passes almost nothing and has nearly the whole supply across it. Above it the current rises steeply and the voltage hardly changes: the knee.',
    done: recorded(SUPPLIES.flatMap((v) => [`vz-${v}`, `vr-${v}`])),
  },
  {
    id: 'other',
    text: 'Change the Zener voltage of DZ1 to 6.8 V, set the supply to 12 V, and read the same two voltages.',
    why: 'The Zener voltage is the one thing that makes one Zener diode different from another. The expected values follow what you set.',
    done: recorded(['vz-other', 'vr-other']),
  },
];

export const zenerCharacteristics: Experiment = {
  slug: 'zener-characteristics',
  title: 'Zener diode characteristics',
  group: 'electronics',
  level: 2,
  minutes: 40,
  objective:
    'Measure the reverse characteristic of a Zener diode: how the voltage across it follows the supply below its Zener voltage, where the knee is, and how little the voltage changes with the current above it. Work out the dynamic resistance from two readings, and see that a different Zener voltage gives a different knee.',
  theory: [
    {
      kind: 'p',
      text: 'A Zener diode is made to break down in the reverse direction at a voltage V_Z that is set in manufacture. Below it the reverse current is only the leakage. At it the current rises exponentially: in the model, I = I_Z exp((V − V_Z) / (1.5 V_T)) with I_Z = 5 mA, so that the voltage rises by 1.5 V_T ln 10 = 89 mV for each tenfold rise of current. That slope is the dynamic resistance r_Z = 1.5 V_T / I, plus the 1 Ω of the diode’s body: a few ohms at 20 mA.',
    },
    {
      kind: 'math',
      latex:
        'V = V_Z + 1.5\\,V_T \\ln\\left(\\dfrac{I}{I_Z}\\right) + I r_s, \\quad r_z = \\dfrac{\\Delta V}{\\Delta I} \\approx \\dfrac{1.5 V_T}{I} + r_s',
    },
    {
      kind: 'p',
      text: 'The readings are checked against this equation solved with the series resistor, with the multimeter’s 10 MΩ across the diode in the closed form, not against the simulator’s own iteration.',
    },
  ],
  requires: {
    parts: ['Zener diode 5.1 V', 'Resistor 330 Ω'],
    instruments: ['DC power supply', 'Multimeter (2)'],
  },
  diagram,
  reference: 'topology',
  bench: { V1: 'PSU1' },
  start: [
    { do: 'instrument', type: 'psu', ref: 'PSU1' },
    { do: 'instrument', type: 'dmm', ref: 'DMM1' },
    { do: 'instrument', type: 'dmm', ref: 'DMM2' },
    { do: 'part', type: 'resistor', ref: 'R1', x: -300, y: 130, set: { resistance: 330 } },
    { do: 'part', type: 'zener', ref: 'DZ1', x: -230, y: 130, set: { breakdownVoltage: 5.1 } },
  ],
  steps,
  tasks: [...sweep, ...other],
  tables: [
    {
      title: 'Reverse characteristic of DZ1',
      columns: [
        { id: 'v', label: 'Supply', unit: 'V' },
        { id: 'vz', label: 'Across the Zener diode', unit: 'V' },
        { id: 'vr', label: 'Across R1', unit: 'V' },
        { id: 'i', label: 'Current, V(R1) / R1', unit: 'A' },
        { id: 've', label: 'Expected across the diode', unit: 'V' },
      ],
      rows: SUPPLIES.map((v) => ({
        label: `${v} V`,
        cells: {
          v: { kind: 'text', text: String(v) },
          vz: { kind: 'task', task: `vz-${v}` },
          vr: { kind: 'task', task: `vr-${v}` },
          i: { kind: 'formula', formula: "vr / part('R1','resistance')", unit: 'A', digits: 4 },
          ve: { kind: 'expected', task: `vz-${v}` },
        },
      })),
    },
    {
      title: 'Dynamic resistance above the knee',
      columns: [
        { id: 'rz', label: 'From 9 V and 15 V', unit: 'Ω' },
        { id: 'rze', label: 'Of the model', unit: 'Ω' },
      ],
      rows: [
        {
          label: 'ΔV / ΔI',
          cells: {
            rz: {
              kind: 'formula',
              formula:
                "(t('vz-15') - t('vz-9')) / ((t('vr-15') - t('vr-9')) / part('R1','resistance'))",
              unit: 'Ω',
              digits: 3,
            },
            rze: {
              kind: 'formula',
              formula:
                "(e('vz-15') - e('vz-9')) / ((e('vr-15') - e('vr-9')) / part('R1','resistance'))",
              unit: 'Ω',
              digits: 3,
            },
          },
        },
      ],
    },
  ],
  expectedObservations: [
    'At 3 V the diode has the whole supply across it, and R1 has nothing: the diode is not conducting.',
    'At 5 V the diode has just reached its knee: about 4.9 V across it and a fraction of a milliampere. At 6 V it holds 5.1 V and takes about 3 mA.',
    'At 9 V and 15 V the voltage across the diode is 5.2 V and 5.3 V while the current goes from 12 to 30 mA: a dynamic resistance of a few ohms.',
    'With the Zener voltage set to 6.8 V and the supply at 12 V the diode holds about 6.9 V.',
  ],
  equations: [
    { label: 'Reverse current', latex: 'I = I_Z \\exp\\left(\\dfrac{V - V_Z}{1.5\\,V_T}\\right)' },
    { label: 'Loop', latex: 'V_S = V + I R' },
    { label: 'Dynamic resistance', latex: 'r_z = \\dfrac{1.5\\,V_T}{I} + r_s' },
  ],
  analysis: [
    {
      kind: 'p',
      text: 'The first table gives the current in the diode from the voltage across R1. Plot the voltage across the diode against that current: it is flat above 1 mA. The second table works out the dynamic resistance between 9 V and 15 V from your readings and from the model: they agree to the resolution of the voltmeter on its 40 V range, 10 mV, which is a tenth of the change being measured.',
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'Why does a Zener diode hold a nearly constant voltage?',
      answer:
        'Above the knee the current rises exponentially with the voltage, so a large change of current is a small change of voltage: 89 mV for each tenfold change.',
    },
    {
      id: 'q2',
      text: 'The diode at 3 V in the experiment had 3 V across it. Is it a regulator then?',
      answer:
        'No. Below its Zener voltage it is not conducting, and the voltage across it is whatever the circuit gives it. It regulates only above the knee.',
    },
    {
      id: 'q3',
      text: 'What happens to a Zener diode that is connected the other way round?',
      answer:
        'It is a forward-biased silicon diode: about 0.7 V across it, whatever the Zener voltage.',
    },
  ],
  solution: [
    { do: 'seat', ref: 'DZ1', at: 'b5' },
    { do: 'seat', ref: 'R1', at: 'a9' },
    { do: 'lead', from: 'PSU1.POS', to: 'c13' },
    { do: 'lead', from: 'PSU1.NEG', to: 'c5' },
    ...psuOn('PSU1'),
    { do: 'lead', from: 'DMM1.VΩ', to: 'd9' },
    { do: 'lead', from: 'DMM1.COM', to: 'd5' },
    { do: 'set', ref: 'DMM1', key: 'mode', value: 'vdc' },
    { do: 'lead', from: 'DMM2.VΩ', to: 'd13' },
    { do: 'lead', from: 'DMM2.COM', to: 'e9' },
    { do: 'set', ref: 'DMM2', key: 'mode', value: 'vdc' },
    ...SUPPLIES.flatMap((v) => [
      setPsu('PSU1', v),
      { do: 'record', task: `vz-${v}` } as const,
      { do: 'record', task: `vr-${v}` } as const,
    ]),
    { do: 'set', ref: 'DZ1', key: 'breakdownVoltage', value: 6.8 },
    setPsu('PSU1', 12),
    { do: 'record', task: 'vz-other' },
    { do: 'record', task: 'vr-other' },
  ],
};

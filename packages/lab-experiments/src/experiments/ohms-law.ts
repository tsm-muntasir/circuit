import { Sketch } from '../sketch.ts';
import type { Experiment, Step, Task } from '../types.ts';

const diagram = (() => {
  const s = new Sketch('ohms-law', "Ohm's law");
  s.part('v1', 'dc_voltage', { x: 100, y: 200 }, { voltage: 5 }, 90);
  s.part('r1', 'resistor', { x: 240, y: 200 }, { resistance: 1000 }, 90);
  s.part('g1', 'ground', { x: 100, y: 320 });
  s.part('g2', 'ground', { x: 240, y: 320 });
  s.wire(s.t('v1', 'P'), s.t('r1', 'A'), [
    { x: 100, y: 120 },
    { x: 240, y: 120 },
  ]);
  s.wire(s.t('r1', 'B'), s.t('g2', 'G'));
  s.wire(s.t('v1', 'N'), s.t('g1', 'G'));
  return s.doc;
})();

const SETTINGS = [3, 6, 9] as const;

const tasks: Task[] = SETTINGS.flatMap((volts) => [
  {
    id: `v${volts}`,
    label: `Voltage across R1 with the supply at ${volts} V`,
    instrument: 'DMM1',
    measure: { kind: 'voltage', plus: 'R1.A', minus: 'R1.B' },
    expected: "v('R1.A','R1.B')",
    with: { V1: volts },
    unit: 'V',
    tolerance: { relative: 0.01 },
    setup: `Set the supply to ${volts} V.`,
    requires: [
      { kind: 'setting', instrument: 'PSU1', key: 'voltage', within: [volts - 0.01, volts + 0.01] },
    ],
  },
  {
    id: `i${volts}`,
    label: `Current through R1 with the supply at ${volts} V`,
    instrument: 'DMM2',
    measure: { kind: 'current', from: 'PSU1.POS', to: 'R1.A' },
    expected: "i('R1')",
    with: { V1: volts },
    unit: 'A',
    tolerance: { relative: 0.01 },
    setup: `Set the supply to ${volts} V.`,
    requires: [
      { kind: 'setting', instrument: 'PSU1', key: 'voltage', within: [volts - 0.01, volts + 0.01] },
    ],
  },
]);

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push R1 into the breadboard.',
    why: 'Parts only join a circuit through the holes they are pushed into.',
    hint: 'Choose R1 in the Objects list, and type a hole such as e1 into its hole field.',
    done: { kind: 'partPlaced', ref: 'R1', on: 'board' },
  },
  {
    id: 'ammeter',
    text: 'Put DMM2 in series with R1: supply plus to the mA socket, COM to R1, and the supply minus to the other end of R1.',
    why: 'An ammeter measures the current that goes through it, so the current has to go through the meter.',
    hint: 'Leads are added in the Connections tab, for example from PSU1.POS to DMM2.MA.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'PSU1.POS', b: 'DMM2.MA' },
        { kind: 'joined', a: 'DMM2.COM', b: 'R1.A' },
        { kind: 'joined', a: 'PSU1.NEG', b: 'R1.B' },
      ],
    },
  },
  {
    id: 'voltmeter',
    text: 'Put DMM1 across R1: the VΩ socket to one end and COM to the other.',
    why: 'A voltmeter measures the difference between two points, so it goes across the part, not in the way of the current.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'DMM1.VΩ', b: 'R1.A' },
        { kind: 'joined', a: 'DMM1.COM', b: 'R1.B' },
      ],
    },
  },
  {
    id: 'modes',
    text: 'Set DMM1 to DC volts and DMM2 to DC milliamps.',
    why: 'A meter set to the wrong function reads nothing useful, and a current range in the wrong place can blow its fuse.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'meterMode', instrument: 'DMM1', mode: 'vdc' },
        { kind: 'meterMode', instrument: 'DMM2', mode: 'madc' },
      ],
    },
  },
  {
    id: 'power',
    text: 'Switch the supply on and press Output.',
    why: 'The output is off when the supply is switched on, so that nothing is energised by surprise.',
    done: { kind: 'outputEnabled', instrument: 'PSU1' },
  },
  {
    id: 'read',
    text: 'Set the supply to 3 V, 6 V and 9 V. At each setting read the voltage and the current and record both.',
    why: 'One pair of readings shows one point. Three show whether the points lie on a straight line.',
    done: { kind: 'all', checks: tasks.map((t) => ({ kind: 'recorded', task: t.id }) as const) },
  },
];

export const ohmsLaw: Experiment = {
  slug: 'ohms-law',
  title: "Ohm's law",
  group: 'basic',
  level: 1,
  minutes: 30,
  objective:
    'Measure the voltage across a resistor and the current through it at three settings of the supply, and show that the ratio of the two is the resistance and does not change.',
  theory: [
    {
      kind: 'p',
      text: 'For a resistor, the voltage across it and the current through it are proportional. The constant of proportion is the resistance.',
    },
    { kind: 'math', latex: 'V = I\\,R \\qquad R = \\dfrac{V}{I}' },
    {
      kind: 'p',
      text: 'The meters are part of the circuit. The ammeter adds its own 1 Ω, and the voltmeter takes a little current of its own, so the readings differ from the ideal by a small amount.',
    },
  ],
  requires: {
    parts: ['Resistor 1 kΩ'],
    instruments: ['DC power supply', '2 × Digital multimeter'],
  },
  diagram,
  bench: { V1: 'PSU1' },
  start: [
    { do: 'instrument', type: 'psu', ref: 'PSU1' },
    { do: 'instrument', type: 'dmm', ref: 'DMM1' },
    { do: 'instrument', type: 'dmm', ref: 'DMM2' },
    { do: 'part', type: 'resistor', ref: 'R1', x: -300, y: 130, set: { resistance: 1000 } },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'Voltage, current and resistance',
      columns: [
        { id: 'v', label: 'Voltage', unit: 'V' },
        { id: 'i', label: 'Current', unit: 'A' },
        { id: 'r', label: 'R = V / I', unit: 'Ω' },
      ],
      rows: SETTINGS.map((volts) => ({
        label: `Supply at ${volts} V`,
        cells: {
          v: { kind: 'task', task: `v${volts}` },
          i: { kind: 'task', task: `i${volts}` },
          r: { kind: 'formula', formula: 'v / i', unit: 'Ω' },
        },
      })),
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'What happened to the current when the voltage was doubled from 3 V to 6 V?',
      answer: 'It doubled. The current is proportional to the voltage.',
    },
    {
      id: 'q2',
      text: 'Is V / I the same in all three rows? What does that say about R1, and why is it not exactly 1000 Ω?',
      answer:
        'It is the same in every row, so R1 is a constant resistance. It differs a little from 1000 Ω because the ammeter has 1 Ω of its own and the meters take a little current.',
    },
  ],
  solution: [
    { do: 'seat', ref: 'R1', at: 'e1' },
    { do: 'set', ref: 'PSU1', key: 'power', value: true },
    { do: 'set', ref: 'PSU1', key: 'output', value: true },
    { do: 'set', ref: 'DMM2', key: 'mode', value: 'madc' },
    { do: 'lead', from: 'PSU1.POS', to: 'DMM2.MA' },
    { do: 'lead', from: 'DMM2.COM', to: 'b1' },
    { do: 'lead', from: 'PSU1.NEG', to: 'b5' },
    { do: 'lead', from: 'DMM1.VΩ', to: 'a1' },
    { do: 'lead', from: 'DMM1.COM', to: 'a5' },
    ...SETTINGS.flatMap((volts) => [
      { do: 'set', ref: 'PSU1', key: 'voltage', value: volts } as const,
      { do: 'record', task: `v${volts}` } as const,
      { do: 'record', task: `i${volts}` } as const,
    ]),
  ],
};

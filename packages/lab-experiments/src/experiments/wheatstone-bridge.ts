import { Sketch } from '../sketch.ts';
import type { Experiment, SolutionStep, Step, Task } from '../types.ts';

const diagram = (() => {
  const s = new Sketch('wheatstone-bridge', 'Wheatstone bridge');
  s.part('v1', 'dc_voltage', { x: 100, y: 200 }, { voltage: 5 }, 90);
  s.part('r1', 'resistor', { x: 240, y: 160 }, { resistance: 1000 }, 90);
  s.part('r2', 'resistor', { x: 400, y: 160 }, { resistance: 1000 }, 90);
  s.part('r3', 'resistor', { x: 240, y: 260 }, { resistance: 2200 }, 90);
  s.part('r4', 'resistor', { x: 400, y: 260 }, { resistance: 2200 }, 90);
  s.part('g1', 'ground', { x: 100, y: 340 });
  s.part('g2', 'ground', { x: 240, y: 340 });
  s.part('g3', 'ground', { x: 400, y: 340 });
  s.wire(s.t('v1', 'P'), s.t('r1', 'A'), [
    { x: 100, y: 100 },
    { x: 240, y: 100 },
  ]);
  s.wire(s.t('r1', 'A'), s.t('r2', 'A'), [
    { x: 240, y: 100 },
    { x: 400, y: 100 },
  ]);
  s.wire(s.t('r1', 'B'), s.t('r3', 'A'));
  s.wire(s.t('r2', 'B'), s.t('r4', 'A'));
  s.wire(s.t('r3', 'B'), s.t('g2', 'G'));
  s.wire(s.t('r4', 'B'), s.t('g3', 'G'));
  s.wire(s.t('v1', 'N'), s.t('g1', 'G'));
  return s.doc;
})();

const tasks: Task[] = [
  {
    id: 'balanced',
    label: 'Voltage across the bridge, balanced',
    instrument: 'DMM1',
    measure: { kind: 'voltage', plus: 'R1.B', minus: 'R2.B' },
    expected: "v('R1.B','R2.B')",
    unit: 'V',
    tolerance: { absolute: 0.005 },
    setup: 'Make R4 2.2 kΩ.',
    requires: [{ kind: 'partValue', ref: 'R4', key: 'resistance', within: [2190, 2210] }],
  },
  {
    id: 'unbalanced',
    label: 'Voltage across the bridge, R4 changed to 3.3 kΩ',
    instrument: 'DMM1',
    measure: { kind: 'voltage', plus: 'R1.B', minus: 'R2.B' },
    expected: "v('R1.B','R2.B')",
    with: { R4: 3300 },
    unit: 'V',
    tolerance: { relative: 0.02 },
    setup: 'Change R4 to 3.3 kΩ.',
    requires: [{ kind: 'partValue', ref: 'R4', key: 'resistance', within: [3290, 3310] }],
  },
];

const steps: Step[] = [
  {
    id: 'place',
    text: 'Build the bridge: R1 and R3 in series, R2 and R4 in series, and the two pairs side by side across the supply.',
    why: 'The bridge is two dividers. Its output is the difference between their middles.',
    hint: 'R1 in e1, R3 in d5, R2 in e10, R4 in d14, with jumper wires a1–a10 and a9–a18.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'R1.B', b: 'R3.A' },
        { kind: 'joined', a: 'R2.B', b: 'R4.A' },
        { kind: 'joined', a: 'R1.A', b: 'R2.A' },
        { kind: 'joined', a: 'R3.B', b: 'R4.B' },
        { kind: 'notJoined', a: 'R1.B', b: 'R2.B' },
      ],
    },
  },
  {
    id: 'supply',
    text: 'Join the supply across the bridge and switch the output on.',
    why: 'The supply is set to 5 V.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'PSU1.POS', b: 'R1.A' },
        { kind: 'joined', a: 'PSU1.NEG', b: 'R3.B' },
        { kind: 'outputEnabled', instrument: 'PSU1' },
      ],
    },
  },
  {
    id: 'meter',
    text: 'Put DMM1 across the middle of the two dividers.',
    why: 'When R1 / R3 equals R2 / R4 the two middles are at the same voltage, and the meter reads nothing.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'DMM1.VΩ', b: 'R1.B' },
        { kind: 'joined', a: 'DMM1.COM', b: 'R2.B' },
      ],
    },
  },
  {
    id: 'read',
    text: 'With R4 at 2.2 kΩ record the voltage across the bridge. Then change R4 to 3.3 kΩ and record it again.',
    why: 'A balanced bridge reads zero. Unbalanced by a known amount it reads a known voltage.',
    done: { kind: 'all', checks: tasks.map((t) => ({ kind: 'recorded', task: t.id }) as const) },
  },
];

const solution: SolutionStep[] = [
  { do: 'seat', ref: 'R1', at: 'e1' },
  { do: 'seat', ref: 'R3', at: 'd5' },
  { do: 'seat', ref: 'R2', at: 'e10' },
  { do: 'seat', ref: 'R4', at: 'd14' },
  { do: 'lead', from: 'a1', to: 'a10' },
  { do: 'lead', from: 'a9', to: 'a18' },
  { do: 'set', ref: 'PSU1', key: 'power', value: true },
  { do: 'set', ref: 'PSU1', key: 'output', value: true },
  { do: 'lead', from: 'PSU1.POS', to: 'b1' },
  { do: 'lead', from: 'PSU1.NEG', to: 'b9' },
  { do: 'lead', from: 'DMM1.VΩ', to: 'b5' },
  { do: 'lead', from: 'DMM1.COM', to: 'b14' },
  { do: 'record', task: 'balanced' },
  { do: 'set', ref: 'R4', key: 'resistance', value: 3300 },
  { do: 'record', task: 'unbalanced' },
];

export const wheatstoneBridge: Experiment = {
  slug: 'wheatstone-bridge',
  title: 'The Wheatstone bridge',
  group: 'theorems',
  level: 2,
  minutes: 35,
  objective:
    'Build a bridge of four resistors, show that it reads zero when the ratios are equal, and measure what it reads when one resistor is changed.',
  theory: [
    {
      kind: 'p',
      text: 'A bridge is two voltage dividers across one supply. The meter joins their middles and reads the difference.',
    },
    {
      kind: 'math',
      latex:
        'V_{\\text{bridge}} = V_S\\left(\\dfrac{R_3}{R_1 + R_3} - \\dfrac{R_4}{R_2 + R_4}\\right)',
    },
    { kind: 'p', text: 'The bridge is balanced, and reads zero, when R1 / R3 = R2 / R4.' },
  ],
  requires: {
    parts: ['R1, R2 1 kΩ', 'R3, R4 2.2 kΩ'],
    instruments: ['DC power supply', 'Digital multimeter'],
  },
  diagram,
  bench: { V1: 'PSU1' },
  start: [
    { do: 'instrument', type: 'psu', ref: 'PSU1', set: { voltage: 5 } },
    { do: 'instrument', type: 'dmm', ref: 'DMM1' },
    { do: 'part', type: 'resistor', ref: 'R1', x: -330, y: 130, set: { resistance: 1000 } },
    { do: 'part', type: 'resistor', ref: 'R2', x: -270, y: 130, set: { resistance: 1000 } },
    { do: 'part', type: 'resistor', ref: 'R3', x: -210, y: 130, set: { resistance: 2200 } },
    { do: 'part', type: 'resistor', ref: 'R4', x: -150, y: 130, set: { resistance: 2200 } },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'The bridge voltage',
      columns: [
        { id: 'm', label: 'Measured', unit: 'V' },
        { id: 'x', label: 'Expected', unit: 'V' },
      ],
      rows: [
        {
          label: 'R4 = 2.2 kΩ (balanced)',
          cells: {
            m: { kind: 'task', task: 'balanced' },
            x: { kind: 'expected', task: 'balanced' },
          },
        },
        {
          label: 'R4 = 3.3 kΩ',
          cells: {
            m: { kind: 'task', task: 'unbalanced' },
            x: { kind: 'expected', task: 'unbalanced' },
          },
        },
      ],
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'Why does the balanced bridge read zero although the supply is on?',
      answer:
        'Both dividers have the same ratio, so their middles are at the same voltage. There is no difference for the meter to read.',
    },
    {
      id: 'q2',
      text: 'Which middle is higher when R4 is 3.3 kΩ, and why?',
      answer: 'The one on the R2 and R4 side: a larger R4 takes a larger share of the supply.',
    },
  ],
  solution,
};

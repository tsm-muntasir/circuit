import { Sketch } from '../sketch.ts';
import type { Experiment, SolutionStep, Step, Task } from '../types.ts';

const diagram = (() => {
  const s = new Sketch('divider-loading', 'Voltage dividers and the loading of a meter');
  s.part('v1', 'dc_voltage', { x: 100, y: 200 }, { voltage: 10 }, 90);
  s.part('r1', 'resistor', { x: 240, y: 160 }, { resistance: 1000 }, 90);
  s.part('r2', 'resistor', { x: 240, y: 260 }, { resistance: 1000 }, 90);
  s.part('r3', 'resistor', { x: 400, y: 160 }, { resistance: 1e6 }, 90);
  s.part('r4', 'resistor', { x: 400, y: 260 }, { resistance: 1e6 }, 90);
  s.part('g1', 'ground', { x: 100, y: 340 });
  s.part('g2', 'ground', { x: 240, y: 340 });
  s.part('g3', 'ground', { x: 400, y: 340 });
  s.wire(s.t('v1', 'P'), s.t('r1', 'A'), [
    { x: 100, y: 100 },
    { x: 240, y: 100 },
  ]);
  s.wire(s.t('r1', 'A'), s.t('r3', 'A'), [
    { x: 240, y: 100 },
    { x: 400, y: 100 },
  ]);
  s.wire(s.t('r1', 'B'), s.t('r2', 'A'));
  s.wire(s.t('r3', 'B'), s.t('r4', 'A'));
  s.wire(s.t('r2', 'B'), s.t('g2', 'G'));
  s.wire(s.t('r4', 'B'), s.t('g3', 'G'));
  s.wire(s.t('v1', 'N'), s.t('g1', 'G'));
  return s.doc;
})();

const tasks: Task[] = [
  {
    id: 'low',
    label: 'Voltage across R2 (the 1 kΩ divider)',
    instrument: 'DMM1',
    measure: { kind: 'voltage', plus: 'R2.A', minus: 'R2.B' },
    expected: "v('R2.A','R2.B')",
    unit: 'V',
    tolerance: { relative: 0.01 },
  },
  {
    id: 'high',
    label: 'Voltage across R4 (the 1 MΩ divider)',
    instrument: 'DMM1',
    measure: { kind: 'voltage', plus: 'R4.A', minus: 'R4.B' },
    expected: "v('R4.A','R4.B')",
    unit: 'V',
    // The meter loads this one, and by how much is the lesson: about 5 %.
    tolerance: { relative: 0.06 },
  },
];

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push R1 and R2 into the breadboard as one divider, and R3 and R4 as another.',
    why: 'A divider is two resistors in series: the voltage in the middle is a share of the supply.',
    hint: 'R1 in e1 and R2 in d5 make the first. R3 in e12 and R4 in d16 make the second.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'R1.B', b: 'R2.A' },
        { kind: 'joined', a: 'R3.B', b: 'R4.A' },
        { kind: 'notJoined', a: 'R1.B', b: 'R3.B' },
      ],
    },
  },
  {
    id: 'supply',
    text: 'Join the supply across both dividers, with the tops together and the bottoms together, and switch the output on.',
    why: 'Both dividers see the same 10 V, and each should give half of it in the middle.',
    hint: 'Short jumper wires join the tops of the two dividers, and their bottoms.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'PSU1.POS', b: 'R1.A' },
        { kind: 'joined', a: 'R1.A', b: 'R3.A' },
        { kind: 'joined', a: 'PSU1.NEG', b: 'R2.B' },
        { kind: 'joined', a: 'R2.B', b: 'R4.B' },
        { kind: 'outputEnabled', instrument: 'PSU1' },
      ],
    },
  },
  {
    id: 'read',
    text: 'Put DMM1 across R2 and record the voltage. Then move it across R4 and record that.',
    why: 'The two dividers give the same voltage on paper. A real meter shows the difference, and the difference is the meter.',
    done: { kind: 'all', checks: tasks.map((t) => ({ kind: 'recorded', task: t.id }) as const) },
  },
];

const solution: SolutionStep[] = [
  { do: 'seat', ref: 'R1', at: 'e1' },
  { do: 'seat', ref: 'R2', at: 'd5' },
  { do: 'seat', ref: 'R3', at: 'e12' },
  { do: 'seat', ref: 'R4', at: 'd16' },
  { do: 'lead', from: 'a1', to: 'a12' },
  { do: 'lead', from: 'a9', to: 'a20' },
  { do: 'set', ref: 'PSU1', key: 'power', value: true },
  { do: 'set', ref: 'PSU1', key: 'output', value: true },
  { do: 'lead', from: 'PSU1.POS', to: 'b1' },
  { do: 'lead', from: 'PSU1.NEG', to: 'c9' },
  { do: 'lead', from: 'DMM1.VΩ', to: 'b5' },
  { do: 'lead', from: 'DMM1.COM', to: 'b9' },
  { do: 'record', task: 'low' },
  { do: 'unlead', from: 'DMM1.VΩ', to: 'b5' },
  { do: 'unlead', from: 'DMM1.COM', to: 'b9' },
  { do: 'lead', from: 'DMM1.VΩ', to: 'b16' },
  { do: 'lead', from: 'DMM1.COM', to: 'b20' },
  { do: 'record', task: 'high' },
];

export const dividerLoading: Experiment = {
  slug: 'divider-loading',
  title: 'Voltage dividers and the loading of a meter',
  group: 'basic',
  level: 2,
  minutes: 30,
  objective:
    'Build two dividers that should each give half of the supply, one of 1 kΩ and one of 1 MΩ, measure the middle of each, and explain why the meter reads one of them low.',
  theory: [
    {
      kind: 'p',
      text: 'Two resistors in series divide the voltage between them in proportion to their resistances.',
    },
    { kind: 'math', latex: 'V_{\\text{out}} = V_S\\,\\dfrac{R_2}{R_1 + R_2}' },
    {
      kind: 'p',
      text: 'A voltmeter is a resistor of its own, 10 MΩ here, in parallel with the part it measures. Across 1 kΩ that changes nothing. Across 1 MΩ it lowers the resistance of the lower half, and so the voltage.',
    },
    {
      kind: 'math',
      latex:
        'R_2 \\parallel R_{\\text{meter}} = \\dfrac{R_2\\,R_{\\text{meter}}}{R_2 + R_{\\text{meter}}}',
    },
  ],
  requires: {
    parts: ['R1, R2 1 kΩ', 'R3, R4 1 MΩ'],
    instruments: ['DC power supply', 'Digital multimeter'],
  },
  diagram,
  bench: { V1: 'PSU1' },
  start: [
    { do: 'instrument', type: 'psu', ref: 'PSU1', set: { voltage: 10 } },
    { do: 'instrument', type: 'dmm', ref: 'DMM1' },
    { do: 'part', type: 'resistor', ref: 'R1', x: -330, y: 130, set: { resistance: 1000 } },
    { do: 'part', type: 'resistor', ref: 'R2', x: -270, y: 130, set: { resistance: 1000 } },
    { do: 'part', type: 'resistor', ref: 'R3', x: -210, y: 130, set: { resistance: 1e6 } },
    { do: 'part', type: 'resistor', ref: 'R4', x: -150, y: 130, set: { resistance: 1e6 } },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'The middle of each divider',
      columns: [
        { id: 'm', label: 'Measured', unit: 'V' },
        { id: 'x', label: 'Expected', unit: 'V' },
        { id: 'e', label: 'Error', unit: '%' },
      ],
      rows: [
        {
          label: '1 kΩ and 1 kΩ',
          cells: {
            m: { kind: 'task', task: 'low' },
            x: { kind: 'expected', task: 'low' },
            e: { kind: 'error', task: 'low' },
          },
        },
        {
          label: '1 MΩ and 1 MΩ',
          cells: {
            m: { kind: 'task', task: 'high' },
            x: { kind: 'expected', task: 'high' },
            e: { kind: 'error', task: 'high' },
          },
        },
      ],
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'Which divider read lower than 5 V, and by how much?',
      answer: 'The 1 MΩ one, by about 5 %: it reads 4.76 V.',
    },
    {
      id: 'q2',
      text: 'Work out the resistance of R4 in parallel with the meter. What voltage does the divider give with that in place of R4?',
      answer:
        'R4 in parallel with 10 MΩ is about 0.909 MΩ. The divider then gives 10 V × 0.909 / (1 + 0.909) = 4.76 V, which is what the meter shows.',
    },
  ],
  solution,
};

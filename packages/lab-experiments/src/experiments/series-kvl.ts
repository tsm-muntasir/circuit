import { Sketch } from '../sketch.ts';
import type { Experiment, SolutionStep, Step, Task } from '../types.ts';

const diagram = (() => {
  const s = new Sketch('series-kvl', 'Resistors in series');
  s.part('v1', 'dc_voltage', { x: 100, y: 200 }, { voltage: 10 }, 90);
  s.part('r1', 'resistor', { x: 240, y: 120 }, { resistance: 1000 });
  s.part('r2', 'resistor', { x: 360, y: 120 }, { resistance: 2200 });
  s.part('r3', 'resistor', { x: 480, y: 120 }, { resistance: 4700 });
  s.part('g1', 'ground', { x: 100, y: 320 });
  s.part('g2', 'ground', { x: 580, y: 320 });
  s.wire(s.t('v1', 'P'), s.t('r1', 'A'), [{ x: 100, y: 120 }]);
  s.wire(s.t('r1', 'B'), s.t('r2', 'A'));
  s.wire(s.t('r2', 'B'), s.t('r3', 'A'));
  s.wire(s.t('r3', 'B'), s.t('g2', 'G'), [{ x: 580, y: 120 }]);
  s.wire(s.t('v1', 'N'), s.t('g1', 'G'));
  return s.doc;
})();

const across = (id: string, label: string, plus: string, minus: string): Task => ({
  id,
  label,
  instrument: 'DMM1',
  measure: { kind: 'voltage', plus, minus },
  expected: `v('${plus}','${minus}')`,
  unit: 'V',
  tolerance: { relative: 0.01 },
});

const tasks: Task[] = [
  across('v1', 'Voltage across R1', 'R1.A', 'R1.B'),
  across('v2', 'Voltage across R2', 'R2.A', 'R2.B'),
  across('v3', 'Voltage across R3', 'R3.A', 'R3.B'),
  across('vs', 'Voltage across all three (the supply)', 'R1.A', 'R3.B'),
  {
    id: 'i',
    label: 'Current in the circuit',
    instrument: 'DMM2',
    measure: { kind: 'current', from: 'PSU1.POS', to: 'R1.A' },
    expected: "i('R1')",
    unit: 'A',
    tolerance: { relative: 0.01 },
  },
];

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push R1, R2 and R3 into the breadboard so that each one starts in the column where the one before it ends.',
    why: 'Resistors in series share a node between them: the same column of five holes.',
    hint: 'R1 in e1, R2 in d5 and R3 in e9 do it.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'partPlaced', ref: 'R1', on: 'board' },
        { kind: 'partPlaced', ref: 'R2', on: 'board' },
        { kind: 'partPlaced', ref: 'R3', on: 'board' },
        { kind: 'joined', a: 'R1.B', b: 'R2.A' },
        { kind: 'joined', a: 'R2.B', b: 'R3.A' },
      ],
    },
  },
  {
    id: 'supply',
    text: 'Join the supply across the three, with DMM2 in series as an ammeter, and switch the output on.',
    why: 'In a series circuit one current goes through every part, so a single ammeter shows it.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'PSU1.POS', b: 'DMM2.MA' },
        { kind: 'joined', a: 'DMM2.COM', b: 'R1.A' },
        { kind: 'joined', a: 'PSU1.NEG', b: 'R3.B' },
        { kind: 'meterMode', instrument: 'DMM2', mode: 'madc' },
        { kind: 'outputEnabled', instrument: 'PSU1' },
      ],
    },
  },
  {
    id: 'read',
    text: 'With DMM1 across each resistor in turn, and across all three, record the voltages. Record the current.',
    why: 'Kirchhoff’s voltage law says the drops add up to the supply. The readings will show how closely they do.',
    hint: 'Move the leads of DMM1 from one resistor to the next: take a lead off, then add another.',
    done: { kind: 'all', checks: tasks.map((t) => ({ kind: 'recorded', task: t.id }) as const) },
  },
];

const solution: SolutionStep[] = [
  { do: 'seat', ref: 'R1', at: 'e1' },
  { do: 'seat', ref: 'R2', at: 'd5' },
  { do: 'seat', ref: 'R3', at: 'e9' },
  { do: 'set', ref: 'PSU1', key: 'power', value: true },
  { do: 'set', ref: 'PSU1', key: 'output', value: true },
  { do: 'set', ref: 'DMM2', key: 'mode', value: 'madc' },
  { do: 'lead', from: 'PSU1.POS', to: 'DMM2.MA' },
  { do: 'lead', from: 'DMM2.COM', to: 'a1' },
  { do: 'lead', from: 'PSU1.NEG', to: 'a13' },
  { do: 'lead', from: 'DMM1.VΩ', to: 'b1' },
  { do: 'lead', from: 'DMM1.COM', to: 'b5' },
  { do: 'record', task: 'v1' },
  { do: 'unlead', from: 'DMM1.VΩ', to: 'b1' },
  { do: 'unlead', from: 'DMM1.COM', to: 'b5' },
  { do: 'lead', from: 'DMM1.VΩ', to: 'b5' },
  { do: 'lead', from: 'DMM1.COM', to: 'b9' },
  { do: 'record', task: 'v2' },
  { do: 'unlead', from: 'DMM1.VΩ', to: 'b5' },
  { do: 'unlead', from: 'DMM1.COM', to: 'b9' },
  { do: 'lead', from: 'DMM1.VΩ', to: 'b9' },
  { do: 'lead', from: 'DMM1.COM', to: 'b13' },
  { do: 'record', task: 'v3' },
  { do: 'unlead', from: 'DMM1.VΩ', to: 'b9' },
  { do: 'unlead', from: 'DMM1.COM', to: 'b13' },
  { do: 'lead', from: 'DMM1.VΩ', to: 'b1' },
  { do: 'lead', from: 'DMM1.COM', to: 'b13' },
  { do: 'record', task: 'vs' },
  { do: 'record', task: 'i' },
];

export const seriesKvl: Experiment = {
  slug: 'series-kvl',
  title: 'Resistors in series and Kirchhoff’s voltage law',
  group: 'basic',
  level: 1,
  minutes: 40,
  objective:
    'Measure the voltage across each of three resistors in series, and show that the drops add up to the supply voltage.',
  theory: [
    {
      kind: 'p',
      text: 'Round any closed loop, the voltages add up to zero. In a series circuit that means the drops across the parts add up to the supply.',
    },
    { kind: 'math', latex: 'V_S = V_1 + V_2 + V_3 \\qquad R_{\\text{total}} = R_1 + R_2 + R_3' },
    {
      kind: 'p',
      text: 'The same current goes through every part, so the larger the resistance, the larger its share of the voltage.',
    },
  ],
  requires: {
    parts: ['R1 1 kΩ', 'R2 2.2 kΩ', 'R3 4.7 kΩ'],
    instruments: ['DC power supply', '2 × Digital multimeter'],
  },
  diagram,
  bench: { V1: 'PSU1' },
  start: [
    { do: 'instrument', type: 'psu', ref: 'PSU1', set: { voltage: 10 } },
    { do: 'instrument', type: 'dmm', ref: 'DMM1' },
    { do: 'instrument', type: 'dmm', ref: 'DMM2' },
    { do: 'part', type: 'resistor', ref: 'R1', x: -330, y: 130, set: { resistance: 1000 } },
    { do: 'part', type: 'resistor', ref: 'R2', x: -250, y: 130, set: { resistance: 2200 } },
    { do: 'part', type: 'resistor', ref: 'R3', x: -170, y: 130, set: { resistance: 4700 } },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'Voltage drops',
      columns: [
        { id: 'm', label: 'Measured', unit: 'V' },
        { id: 'x', label: 'Expected', unit: 'V' },
        { id: 'e', label: 'Error', unit: '%' },
      ],
      rows: [
        ...(['v1', 'v2', 'v3', 'vs'] as const).map((task, i) => ({
          label: ['R1', 'R2', 'R3', 'Supply'][i]!,
          cells: {
            m: { kind: 'task', task } as const,
            x: { kind: 'expected', task } as const,
            e: { kind: 'error', task } as const,
          },
        })),
        {
          label: 'R1 + R2 + R3',
          cells: {
            m: { kind: 'formula', formula: "t('v1') + t('v2') + t('v3')", unit: 'V' },
            x: { kind: 'formula', formula: "t('vs')", unit: 'V' },
            e: {
              kind: 'formula',
              formula: "100 * (t('v1') + t('v2') + t('v3') - t('vs')) / t('vs')",
              unit: '',
              digits: 3,
            },
          },
        },
      ],
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'How close is the sum of the three drops to the voltage across all three? Why is it not exactly equal?',
      answer:
        'Within a fraction of a percent. The displays round to the last digit, and the voltmeter takes a little current, which changes the circuit it measures.',
    },
    {
      id: 'q2',
      text: 'Which resistor has the largest drop, and why?',
      answer:
        'R3, the largest resistance: the same current goes through all three, so the drop is proportional to the resistance.',
    },
  ],
  solution,
};

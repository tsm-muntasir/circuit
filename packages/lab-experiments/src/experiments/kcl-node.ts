import { Sketch } from '../sketch.ts';
import type { Experiment, SolutionStep, Step, Task } from '../types.ts';

const diagram = (() => {
  const s = new Sketch('kcl-node', 'Currents at a node');
  s.part('v1', 'dc_voltage', { x: 100, y: 200 }, { voltage: 10 }, 90);
  s.part('r1', 'resistor', { x: 240, y: 120 }, { resistance: 1000 });
  s.part('r2', 'resistor', { x: 360, y: 200 }, { resistance: 2200 }, 90);
  s.part('r3', 'resistor', { x: 460, y: 200 }, { resistance: 3300 }, 90);
  s.part('g1', 'ground', { x: 100, y: 320 });
  s.part('g2', 'ground', { x: 360, y: 320 });
  s.part('g3', 'ground', { x: 460, y: 320 });
  const node = s.junction('n', { x: 360, y: 120 });
  s.wire(s.t('v1', 'P'), s.t('r1', 'A'), [{ x: 100, y: 120 }]);
  s.wire(s.t('r1', 'B'), node);
  s.wire(node, s.t('r2', 'A'));
  s.wire(node, s.t('r3', 'A'), [{ x: 460, y: 120 }]);
  s.wire(s.t('r2', 'B'), s.t('g2', 'G'));
  s.wire(s.t('r3', 'B'), s.t('g3', 'G'));
  s.wire(s.t('v1', 'N'), s.t('g1', 'G'));
  return s.doc;
})();

const across = (id: string, ref: string): Task => ({
  id,
  label: `Voltage across ${ref}`,
  instrument: 'DMM1',
  measure: { kind: 'voltage', plus: `${ref}.A`, minus: `${ref}.B` },
  expected: `v('${ref}.A','${ref}.B')`,
  unit: 'V',
  tolerance: { relative: 0.01 },
});

const tasks: Task[] = [across('v1', 'R1'), across('v2', 'R2'), across('v3', 'R3')];

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push R1 into the breadboard, and R2 and R3 side by side so that their upper ends are in the column where R1 ends.',
    why: 'That column is the node: the one point where three currents meet.',
    hint: 'R1 in e1, R2 in d5 and R3 in c5.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'R1.B', b: 'R2.A' },
        { kind: 'joined', a: 'R1.B', b: 'R3.A' },
        { kind: 'joined', a: 'R2.B', b: 'R3.B' },
      ],
    },
  },
  {
    id: 'supply',
    text: 'Join the supply across the circuit and switch the output on.',
    why: 'The supply is set to 10 V.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'PSU1.POS', b: 'R1.A' },
        { kind: 'joined', a: 'PSU1.NEG', b: 'R2.B' },
        { kind: 'outputEnabled', instrument: 'PSU1' },
      ],
    },
  },
  {
    id: 'read',
    text: 'Record the voltage across R1, across R2 and across R3.',
    why: 'You know each resistance, so each voltage gives you the current in that part: I = V / R. Then you can check the currents at the node.',
    done: { kind: 'all', checks: tasks.map((t) => ({ kind: 'recorded', task: t.id }) as const) },
  },
];

const solution: SolutionStep[] = [
  { do: 'seat', ref: 'R1', at: 'e1' },
  { do: 'seat', ref: 'R2', at: 'd5' },
  { do: 'seat', ref: 'R3', at: 'c5' },
  { do: 'set', ref: 'PSU1', key: 'power', value: true },
  { do: 'set', ref: 'PSU1', key: 'output', value: true },
  { do: 'lead', from: 'PSU1.POS', to: 'a1' },
  { do: 'lead', from: 'PSU1.NEG', to: 'a9' },
  { do: 'lead', from: 'DMM1.VΩ', to: 'b1' },
  { do: 'lead', from: 'DMM1.COM', to: 'b5' },
  { do: 'record', task: 'v1' },
  { do: 'unlead', from: 'DMM1.VΩ', to: 'b1' },
  { do: 'unlead', from: 'DMM1.COM', to: 'b5' },
  { do: 'lead', from: 'DMM1.VΩ', to: 'b5' },
  { do: 'lead', from: 'DMM1.COM', to: 'b9' },
  { do: 'record', task: 'v2' },
  { do: 'record', task: 'v3' },
];

const current = (n: number) => ({
  v: { kind: 'task', task: `v${n}` } as const,
  r: { kind: 'formula', formula: `part('R${n}', 'resistance')`, unit: 'Ω' } as const,
  i: { kind: 'formula', formula: 'v / r', unit: 'A' } as const,
});

export const kclNode: Experiment = {
  slug: 'kcl-node',
  title: 'Kirchhoff’s current law at a node',
  group: 'basic',
  level: 2,
  minutes: 30,
  objective:
    'Find the current in each of three resistors that meet at a node from the voltage across it, and show that the current into the node equals the currents out of it.',
  theory: [
    {
      kind: 'p',
      text: 'The current into a node equals the current out of it: charge does not collect at a point.',
    },
    { kind: 'math', latex: 'I_1 = I_2 + I_3' },
    {
      kind: 'p',
      text: 'The current in a resistor is found from the voltage across it and its resistance.',
    },
    { kind: 'math', latex: 'I_n = \\dfrac{V_n}{R_n}' },
  ],
  requires: {
    parts: ['R1 1 kΩ', 'R2 2.2 kΩ', 'R3 3.3 kΩ'],
    instruments: ['DC power supply', 'Digital multimeter'],
  },
  diagram,
  bench: { V1: 'PSU1' },
  start: [
    { do: 'instrument', type: 'psu', ref: 'PSU1', set: { voltage: 10 } },
    { do: 'instrument', type: 'dmm', ref: 'DMM1' },
    { do: 'part', type: 'resistor', ref: 'R1', x: -330, y: 130, set: { resistance: 1000 } },
    { do: 'part', type: 'resistor', ref: 'R2', x: -250, y: 130, set: { resistance: 2200 } },
    { do: 'part', type: 'resistor', ref: 'R3', x: -170, y: 130, set: { resistance: 3300 } },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'Voltages and the currents they give',
      columns: [
        { id: 'v', label: 'Voltage', unit: 'V' },
        { id: 'r', label: 'Resistance', unit: 'Ω' },
        { id: 'i', label: 'Current = V / R', unit: 'A' },
      ],
      rows: [
        { label: 'R1', cells: current(1) },
        { label: 'R2', cells: current(2) },
        { label: 'R3', cells: current(3) },
        {
          label: 'I1 − (I2 + I3)',
          cells: {
            i: {
              kind: 'formula',
              formula:
                "t('v1') / part('R1','resistance') - (t('v2') / part('R2','resistance') + t('v3') / part('R3','resistance'))",
              unit: 'A',
              digits: 2,
            },
          },
        },
      ],
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'How close to zero is I1 − (I2 + I3)? Compare it with I1.',
      answer:
        'A thousandth of I1 or less. What is left comes from the rounding of the displays and the current the meter takes.',
    },
    {
      id: 'q2',
      text: 'R2 and R3 were different but joined at both ends. What do their voltages say about that?',
      answer:
        'They are the same: two parts joined at both ends have the same voltage, and they share the current in the ratio of their conductances.',
    },
  ],
  solution,
};

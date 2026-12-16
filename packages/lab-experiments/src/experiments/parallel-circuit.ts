import { Sketch } from '../sketch.ts';
import type { Experiment, SolutionStep, Step, Task } from '../types.ts';

const diagram = (() => {
  const s = new Sketch('parallel-circuit', 'Resistors in parallel');
  s.part('v1', 'dc_voltage', { x: 100, y: 200 }, { voltage: 5 }, 90);
  s.part('r1', 'resistor', { x: 240, y: 200 }, { resistance: 330 }, 90);
  s.part('r2', 'resistor', { x: 340, y: 200 }, { resistance: 470 }, 90);
  s.part('r3', 'resistor', { x: 440, y: 200 }, { resistance: 1000 }, 90);
  s.part('g1', 'ground', { x: 100, y: 340 });
  s.part('g2', 'ground', { x: 240, y: 340 });
  const t1 = s.junction('t1', { x: 240, y: 120 });
  const t2 = s.junction('t2', { x: 340, y: 120 });
  const b1 = s.junction('b1', { x: 240, y: 300 });
  const b2 = s.junction('b2', { x: 340, y: 300 });
  s.wire(s.t('v1', 'P'), t1, [{ x: 100, y: 120 }]);
  s.wire(t1, s.t('r1', 'A'));
  s.wire(t1, t2);
  s.wire(t2, s.t('r2', 'A'));
  s.wire(t2, s.t('r3', 'A'), [{ x: 440, y: 120 }]);
  s.wire(s.t('r1', 'B'), b1);
  s.wire(s.t('r2', 'B'), b2);
  s.wire(b1, b2);
  s.wire(s.t('r3', 'B'), b2, [{ x: 440, y: 300 }]);
  s.wire(b1, s.t('g2', 'G'), []);
  s.wire(s.t('v1', 'N'), s.t('g1', 'G'));
  return s.doc;
})();

const tasks: Task[] = [
  {
    id: 'v',
    label: 'Voltage across the three resistors',
    instrument: 'DMM1',
    measure: { kind: 'voltage', plus: 'R1.A', minus: 'R1.B' },
    expected: "v('R1.A','R1.B')",
    unit: 'V',
    tolerance: { relative: 0.02 },
  },
  {
    id: 'i',
    label: 'Total current from the supply',
    instrument: 'DMM2',
    measure: { kind: 'current', from: 'PSU1.POS', to: 'R1.A' },
    expected: "i('R1') + i('R2') + i('R3')",
    unit: 'A',
    tolerance: { relative: 0.02 },
  },
  {
    id: 'req',
    label: 'Resistance of the three together, by the ohmmeter',
    instrument: 'DMM1',
    measure: { kind: 'resistance', a: 'R1.A', b: 'R1.B' },
    expected: "1 / (1 / r('R1') + 1 / r('R2') + 1 / r('R3'))",
    unit: 'Ω',
    tolerance: { relative: 0.02 },
    setup: 'Switch the supply output off first.',
  },
];

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push R1, R2 and R3 into the breadboard with all their left ends in one column and all their right ends in another.',
    why: 'Resistors in parallel have both ends in common: the same two columns.',
    hint: 'R1 in e1, R2 in d1 and R3 in c1.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'R1.A', b: 'R2.A' },
        { kind: 'joined', a: 'R2.A', b: 'R3.A' },
        { kind: 'joined', a: 'R1.B', b: 'R2.B' },
        { kind: 'joined', a: 'R2.B', b: 'R3.B' },
        { kind: 'notJoined', a: 'R1.A', b: 'R1.B' },
      ],
    },
  },
  {
    id: 'supply',
    text: 'Join the supply across the three through DMM2 as an ammeter, put DMM1 across them. Switch the supply on and press Output.',
    why: 'The ammeter sees the whole current from the supply. The voltmeter sees the one voltage that all three share.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'PSU1.POS', b: 'DMM2.MA' },
        { kind: 'joined', a: 'DMM2.COM', b: 'R1.A' },
        { kind: 'joined', a: 'PSU1.NEG', b: 'R1.B' },
        { kind: 'joined', a: 'DMM1.VΩ', b: 'R1.A' },
        { kind: 'joined', a: 'DMM1.COM', b: 'R1.B' },
        { kind: 'meterMode', instrument: 'DMM2', mode: 'madc' },
      ],
    },
  },
  {
    id: 'read',
    text: 'Record the voltage and the total current. Then switch the supply output off, set DMM1 to resistance, and record the resistance of the three together.',
    why: 'The resistance found by the ohmmeter and the one found as voltage over current are two routes to the same number.',
    done: { kind: 'all', checks: tasks.map((t) => ({ kind: 'recorded', task: t.id }) as const) },
  },
];

const solution: SolutionStep[] = [
  { do: 'seat', ref: 'R1', at: 'e1' },
  { do: 'seat', ref: 'R2', at: 'd1' },
  { do: 'seat', ref: 'R3', at: 'c1' },
  { do: 'set', ref: 'PSU1', key: 'power', value: true },
  { do: 'set', ref: 'PSU1', key: 'output', value: true },
  { do: 'set', ref: 'DMM2', key: 'mode', value: 'madc' },
  { do: 'lead', from: 'PSU1.POS', to: 'DMM2.MA' },
  { do: 'lead', from: 'DMM2.COM', to: 'a1' },
  { do: 'lead', from: 'PSU1.NEG', to: 'a5' },
  { do: 'lead', from: 'DMM1.VΩ', to: 'b1' },
  { do: 'lead', from: 'DMM1.COM', to: 'b5' },
  { do: 'record', task: 'v' },
  { do: 'record', task: 'i' },
  { do: 'set', ref: 'PSU1', key: 'output', value: false },
  { do: 'set', ref: 'DMM1', key: 'mode', value: 'ohm' },
  { do: 'record', task: 'req' },
];

export const parallelCircuit: Experiment = {
  slug: 'parallel-circuit',
  title: 'Resistors in parallel',
  group: 'basic',
  level: 1,
  minutes: 35,
  objective:
    'Join three resistors in parallel, measure the voltage across them and the current from the supply, and find the resistance of the three together in two ways.',
  theory: [
    {
      kind: 'p',
      text: 'Resistors in parallel have the same voltage across them, and the currents in them add up to the current from the supply.',
    },
    {
      kind: 'math',
      latex:
        '\\dfrac{1}{R_{\\text{eq}}} = \\dfrac{1}{R_1} + \\dfrac{1}{R_2} + \\dfrac{1}{R_3} \\qquad I = I_1 + I_2 + I_3',
    },
    {
      kind: 'p',
      text: 'The resistance of the combination is less than that of the smallest part, because every part adds another way for the current to go.',
    },
  ],
  requires: {
    parts: ['R1 330 Ω', 'R2 470 Ω', 'R3 1 kΩ'],
    instruments: ['DC power supply', '2 × Digital multimeter'],
  },
  diagram,
  bench: { V1: 'PSU1' },
  start: [
    { do: 'instrument', type: 'psu', ref: 'PSU1', set: { voltage: 5 } },
    { do: 'instrument', type: 'dmm', ref: 'DMM1' },
    { do: 'instrument', type: 'dmm', ref: 'DMM2' },
    { do: 'part', type: 'resistor', ref: 'R1', x: -330, y: 130, set: { resistance: 330 } },
    { do: 'part', type: 'resistor', ref: 'R2', x: -250, y: 130, set: { resistance: 470 } },
    { do: 'part', type: 'resistor', ref: 'R3', x: -170, y: 130, set: { resistance: 1000 } },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'The three resistors together',
      columns: [
        { id: 'm', label: 'Measured', unit: '' },
        { id: 'x', label: 'Expected', unit: '' },
        { id: 'e', label: 'Error', unit: '%' },
      ],
      rows: [
        ...(['v', 'i', 'req'] as const).map((task, i) => ({
          label: ['Voltage', 'Total current', 'Resistance by the ohmmeter'][i]!,
          cells: {
            m: { kind: 'task', task } as const,
            x: { kind: 'expected', task } as const,
            e: { kind: 'error', task } as const,
          },
        })),
        {
          label: 'Resistance as V / I',
          cells: {
            m: { kind: 'formula', formula: "t('v') / t('i')", unit: 'Ω' },
            x: { kind: 'formula', formula: "e('req')", unit: 'Ω' },
            e: {
              kind: 'formula',
              formula: "100 * (t('v') / t('i') - e('req')) / e('req')",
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
      text: 'Is the resistance of the three together more or less than the smallest, 330 Ω? Why?',
      answer:
        'Less. Each resistor is another path for the current, so the supply sees an easier way through, not a harder one.',
    },
    {
      id: 'q2',
      text: 'Why must the supply output be off when the ohmmeter is used?',
      answer:
        'The ohmmeter drives its own small current through the circuit. A live source in it gives a wrong reading, so the meter shows ---- and says why.',
    },
  ],
  solution,
};

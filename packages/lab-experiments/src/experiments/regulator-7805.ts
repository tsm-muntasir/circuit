import { Sketch } from '../sketch.ts';
import type { Experiment, Step, Task } from '../types.ts';

/** The 7805 holds 5 V while its input is more than 2 V above that. Below it the output is the input less 2 V. */
const OUTPUT = 5;
const DROPOUT = 2;
const SETTINGS = [12, 9, 7.5, 6, 5] as const;
const expectedOut = (volts: number): number => Math.min(OUTPUT, volts - DROPOUT);

const diagram = (() => {
  const s = new Sketch('regulator-7805', 'A 7805 regulator and its load');
  s.part('v1', 'dc_voltage', { x: 100, y: 200 }, { voltage: 12 }, 90);
  s.part('v2', 'dc_voltage', { x: 240, y: 200 }, { voltage: OUTPUT }, 90);
  s.part('r1', 'resistor', { x: 380, y: 200 }, { resistance: 100 }, 90);
  s.part('g1', 'ground', { x: 100, y: 320 });
  s.part('g2', 'ground', { x: 240, y: 320 });
  s.part('g3', 'ground', { x: 380, y: 320 });
  s.wire(s.t('v1', 'N'), s.t('g1', 'G'));
  s.wire(s.t('v2', 'N'), s.t('g2', 'G'));
  s.wire(s.t('v2', 'P'), s.t('r1', 'A'), [
    { x: 240, y: 120 },
    { x: 380, y: 120 },
  ]);
  s.wire(s.t('r1', 'B'), s.t('g3', 'G'));
  return s.doc;
})();

const tasks: Task[] = SETTINGS.map((volts) => ({
  id: `v${String(volts).replace('.', '_')}`,
  label: `Output of the regulator with the input at ${volts} V`,
  instrument: 'DMM1',
  measure: { kind: 'voltage', plus: 'U1.OUT', minus: 'U1.COM' },
  expected: "v('R1.A','R1.B')",
  with: { V2: expectedOut(volts) },
  unit: 'V',
  tolerance: { relative: 0.03, absolute: 0.03 },
  setup: `Set the supply to ${volts} V.`,
  requires: [
    { kind: 'setting', instrument: 'PSU1', key: 'voltage', within: [volts - 0.01, volts + 0.01] },
  ],
}));

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push the regulator U1 into the breadboard at e1, so that its three leads are in columns 1, 2 and 3, and the 100 Ω resistor R1 at f10.',
    why: 'The three leads of a 78xx are, in order, the input, the common and the output.',
    hint: 'Choose U1 and R1 in the Objects list and type a hole in the hole field of each. The leads of U1 are IN, COM and OUT.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'partPlaced', ref: 'U1', on: 'board' },
        { kind: 'partPlaced', ref: 'R1', on: 'board' },
      ],
    },
  },
  {
    id: 'supply',
    text: 'Connect the supply plus to the input of U1, and the supply minus to its common.',
    why: 'The regulator is a three-terminal part: its common is the reference for both the input and the output, so the supply minus goes there.',
    hint: 'Leads are added in the Connections tab, for example PSU1.POS to a1, and PSU1.NEG to the rail T-1 and from there to the strip of COM.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'PSU1.POS', b: 'U1.IN' },
        { kind: 'joined', a: 'PSU1.NEG', b: 'U1.COM' },
      ],
    },
  },
  {
    id: 'load',
    text: 'Connect R1 between the output of U1 and its common.',
    why: 'A load of 100 Ω takes 50 mA at 5 V, so the output is read with the regulator working.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'R1.A', b: 'U1.OUT' },
        { kind: 'joined', a: 'R1.B', b: 'U1.COM' },
      ],
    },
  },
  {
    id: 'meter',
    text: 'Put DMM1 on DC volts across the output: VΩ to the output and COM to the common of U1.',
    why: 'The output is the voltage between the output lead and the common lead.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'meterMode', instrument: 'DMM1', mode: 'vdc' },
        { kind: 'joined', a: 'DMM1.VΩ', b: 'U1.OUT' },
        { kind: 'joined', a: 'DMM1.COM', b: 'U1.COM' },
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
    text: 'Set the supply to 12 V, 9 V, 7.5 V, 6 V and 5 V. At each setting record the output of the regulator.',
    why: 'The output stays at 5 V while the input is high enough, and falls with the input when it is not.',
    done: { kind: 'all', checks: tasks.map((t) => ({ kind: 'recorded', task: t.id }) as const) },
  },
];

export const regulator7805: Experiment = {
  slug: 'regulator-7805',
  title: 'The 7805 regulator and its dropout',
  group: 'electronics',
  level: 2,
  minutes: 30,
  objective:
    'Measure the output of a 7805 regulator as its input is lowered from 12 V to 5 V, and find the input below which it stops regulating.',
  theory: [
    {
      kind: 'p',
      text: 'A 7805 holds its output at 5 V while its input is high enough. Its pass element needs a voltage across it to work, called the dropout voltage: about 2 V. Below an input of 7 V the output is not 5 V any more but the input less the dropout.',
    },
    {
      kind: 'math',
      latex: 'V_{out} = \\min\\left(5\\,\\mathrm{V},\\; V_{in} - V_{dropout}\\right)',
    },
    {
      kind: 'p',
      text: 'Above the dropout the output hardly moves with the input. The difference between input and output is dissipated in the regulator as heat, which is why a regulator with a high input and a heavy load gets hot.',
    },
  ],
  requires: {
    parts: ['7805 regulator', 'Resistor 100 Ω'],
    instruments: ['DC power supply', 'Digital multimeter'],
  },
  diagram,
  bench: {},
  compare: false,
  start: [
    { do: 'instrument', type: 'psu', ref: 'PSU1' },
    { do: 'instrument', type: 'dmm', ref: 'DMM1' },
    { do: 'part', type: 'regulator', ref: 'U1', x: -300, y: 130, set: { model: '7805' } },
    { do: 'part', type: 'resistor', ref: 'R1', x: -250, y: 130, set: { resistance: 100 } },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'Output of the regulator against its input',
      columns: [
        { id: 'in', label: 'Input', unit: 'V' },
        { id: 'v', label: 'Output', unit: 'V' },
        { id: 'e', label: 'Expected', unit: 'V' },
      ],
      rows: SETTINGS.map((volts) => ({
        label: `Input ${volts} V`,
        cells: {
          in: { kind: 'text', text: String(volts) },
          v: { kind: 'task', task: `v${String(volts).replace('.', '_')}` },
          e: { kind: 'expected', task: `v${String(volts).replace('.', '_')}` },
        },
      })),
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'What input is the lowest at which the 7805 still gives 5 V, and how do your readings show it?',
      answer:
        'About 7 V: 5 V and the dropout of about 2 V. At 7.5 V the output is still 5 V and at 6 V it has fallen to about 4 V.',
    },
    {
      id: 'q2',
      text: 'At an input of 12 V and a load of 50 mA, how much power does the regulator dissipate?',
      answer: '(12 V − 5 V) × 50 mA = 0.35 W, which is turned into heat in the regulator.',
    },
  ],
  solution: [
    { do: 'seat', ref: 'U1', at: 'e1' },
    { do: 'seat', ref: 'R1', at: 'f10' },
    { do: 'lead', from: 'PSU1.POS', to: 'a1' },
    { do: 'lead', from: 'PSU1.NEG', to: 'T-1' },
    { do: 'lead', from: 'a2', to: 'T-2' },
    { do: 'lead', from: 'b3', to: 'g10' },
    { do: 'lead', from: 'g14', to: 'T-3' },
    { do: 'lead', from: 'DMM1.VΩ', to: 'c3' },
    { do: 'lead', from: 'DMM1.COM', to: 'T-4' },
    { do: 'set', ref: 'PSU1', key: 'power', value: true },
    { do: 'set', ref: 'PSU1', key: 'output', value: true },
    ...SETTINGS.flatMap((volts) => [
      { do: 'set', ref: 'PSU1', key: 'voltage', value: volts } as const,
      { do: 'record', task: `v${String(volts).replace('.', '_')}` } as const,
    ]),
  ],
};

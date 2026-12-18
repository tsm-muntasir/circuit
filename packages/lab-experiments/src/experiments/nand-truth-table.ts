import type { Experiment, Step, Task } from '../types.ts';
import { SUPPLY_5V, level, outputDiagram, pinTask } from './digital.ts';

/** The four rows of the table, in the order they are read: a switch closed is a low input, open a high one. */
const ROWS = [
  { a: 1, b: 1, out: 0 },
  { a: 0, b: 1, out: 1 },
  { a: 1, b: 0, out: 1 },
  { a: 0, b: 0, out: 1 },
] as const;

const tasks: Task[] = ROWS.map((r) =>
  pinTask({
    id: `r${r.a}${r.b}`,
    label: `Output of the gate with A = ${r.a} and B = ${r.b}`,
    meter: 'DMM1',
    pin: 'U1.3',
    high: r.out === 1,
    setup: `Set A to ${r.a} and B to ${r.b}: a closed switch is a 0 and an open one is a 1.`,
    requires: [level('SW1', r.a), level('SW2', r.b)],
  }),
);

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push the 7400 into the breadboard with its notch to the left, at f1, and the two switches at a20 and a30.',
    why: 'A 74-series package straddles the gap in the middle of the board, so that the pins on the two sides are not joined.',
    hint: 'Choose U1 in the Objects list and type f1 in the hole field. Pin 1 is at f1; pins 8 to 14 are on the other side, pin 14 across from pin 1.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'partPlaced', ref: 'U1', on: 'board' },
        { kind: 'partPlaced', ref: 'SW1', on: 'board' },
        { kind: 'partPlaced', ref: 'SW2', on: 'board' },
      ],
    },
  },
  {
    id: 'supply',
    text: 'Set the supply to 5 V and connect it: plus to pin 14 of U1, minus to pin 7.',
    why: 'A logic IC works from 4.5 V to 5.5 V. It has no supply of its own: a gate with its supply pins left alone does nothing, whatever its inputs are.',
    hint: 'Leads are added in the Connections tab. Bring the supply to the rails, for example PSU1.POS to T+1 and PSU1.NEG to T-1, and then from the rails to the strips of pin 14 and pin 7.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'PSU1.POS', b: 'U1.14' },
        { kind: 'joined', a: 'PSU1.NEG', b: 'U1.7' },
      ],
    },
  },
  {
    id: 'inputs',
    text: 'Connect switch SW1 between pin 1 (input A) and ground, and SW2 between pin 2 (input B) and ground.',
    why: 'A closed switch pulls its input to ground, which is a 0. An open one lets the input rise to the supply, which is a 1: a 74LS input left alone reads high.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'SW1.1', b: 'U1.1' },
        { kind: 'joined', a: 'SW1.2', b: 'PSU1.NEG' },
        { kind: 'joined', a: 'SW2.1', b: 'U1.2' },
        { kind: 'joined', a: 'SW2.2', b: 'PSU1.NEG' },
      ],
    },
  },
  {
    id: 'meter',
    text: 'Put DMM1 on DC volts between pin 3, the output, and the supply minus.',
    why: 'The output of a gate is a voltage. Whether it is a 0 or a 1 is read from it: below 0.8 V is a 0, above 2 V is a 1.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'meterMode', instrument: 'DMM1', mode: 'vdc' },
        { kind: 'joined', a: 'DMM1.VΩ', b: 'U1.3' },
        { kind: 'joined', a: 'DMM1.COM', b: 'PSU1.NEG' },
      ],
    },
  },
  {
    id: 'power',
    text: 'Switch the supply on and press Output.',
    why: 'The output is off when the supply is switched on, so that nothing is energised by surprise.',
    done: SUPPLY_5V,
  },
  {
    id: 'read',
    text: 'Set the switches to each of the four combinations of A and B and record the output voltage of each.',
    why: 'Four voltages make the truth table of the gate: the output is a 0 only when both inputs are 1.',
    done: { kind: 'all', checks: tasks.map((t) => ({ kind: 'recorded', task: t.id }) as const) },
  },
];

export const nandTruthTable: Experiment = {
  slug: 'nand-truth-table',
  title: 'The NAND gate and its truth table',
  group: 'digital',
  level: 1,
  minutes: 25,
  objective:
    'Measure the output of a 7400 NAND gate for each combination of its two inputs, read each voltage as a logic level, and write down the truth table.',
  theory: [
    {
      kind: 'p',
      text: 'A logic gate has inputs and an output that are each at one of two voltages, read as 0 and 1. A NAND gate gives a 0 when both its inputs are 1, and a 1 otherwise.',
    },
    { kind: 'math', latex: 'Y = \\overline{A \\cdot B}' },
    {
      kind: 'p',
      text: 'The 74LS family reads an input below 0.8 V as a 0 and above 2.0 V as a 1. Between the two the input is not a level at all, and what the gate does is not defined. An output is about 3.4 V when it is 1 and about 0.25 V when it is 0.',
    },
  ],
  requires: {
    parts: ['7400 quad NAND', '2 × Switch'],
    instruments: ['DC power supply', 'Digital multimeter'],
  },
  diagram: outputDiagram('nand-truth-table', 'The output of a 7400 gate'),
  bench: {},
  compare: false,
  start: [
    { do: 'instrument', type: 'psu', ref: 'PSU1' },
    { do: 'instrument', type: 'dmm', ref: 'DMM1' },
    { do: 'part', type: 'ic-dip14', ref: 'U1', x: -300, y: 130, set: { device: '7400' } },
    { do: 'part', type: 'switch', ref: 'SW1', x: -250, y: 130 },
    { do: 'part', type: 'switch', ref: 'SW2', x: -200, y: 130 },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'Truth table of the NAND gate',
      columns: [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
        { id: 'v', label: 'Output voltage', unit: 'V' },
        { id: 'e', label: 'Expected', unit: 'V' },
        { id: 'y', label: 'Y' },
      ],
      rows: ROWS.map((r) => ({
        label: `A = ${r.a}, B = ${r.b}`,
        cells: {
          a: { kind: 'text', text: String(r.a) },
          b: { kind: 'text', text: String(r.b) },
          v: { kind: 'task', task: `r${r.a}${r.b}` },
          e: { kind: 'expected', task: `r${r.a}${r.b}` },
          y: { kind: 'text', text: String(r.out) },
        },
      })),
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'Leave input B open and set A to 0. What is the output, and why?',
      answer:
        'A 1. A NAND gate with one input at 0 gives a 1 whatever the other is, and an input left open reads high in any case.',
    },
    {
      id: 'q2',
      text: 'Join the two inputs together and drive them as one. What function does the gate have now?',
      answer: 'It is an inverter: the output is the opposite of the input.',
    },
  ],
  solution: [
    { do: 'seat', ref: 'U1', at: 'f1' },
    { do: 'seat', ref: 'SW1', at: 'a20' },
    { do: 'seat', ref: 'SW2', at: 'a30' },
    { do: 'set', ref: 'PSU1', key: 'voltage', value: 5 },
    { do: 'lead', from: 'PSU1.POS', to: 'T+1' },
    { do: 'lead', from: 'PSU1.NEG', to: 'T-1' },
    { do: 'lead', from: 'T+2', to: 'a1' },
    { do: 'lead', from: 'T-2', to: 'g7' },
    { do: 'lead', from: 'b20', to: 'h1' },
    { do: 'lead', from: 'b22', to: 'T-3' },
    { do: 'lead', from: 'b30', to: 'h2' },
    { do: 'lead', from: 'b32', to: 'T-4' },
    { do: 'lead', from: 'DMM1.VΩ', to: 'h3' },
    { do: 'lead', from: 'DMM1.COM', to: 'T-5' },
    { do: 'set', ref: 'PSU1', key: 'power', value: true },
    { do: 'set', ref: 'PSU1', key: 'output', value: true },
    { do: 'record', task: 'r11' },
    { do: 'set', ref: 'SW1', key: 'closed', value: true },
    { do: 'record', task: 'r01' },
    { do: 'set', ref: 'SW1', key: 'closed', value: false },
    { do: 'set', ref: 'SW2', key: 'closed', value: true },
    { do: 'record', task: 'r10' },
    { do: 'set', ref: 'SW1', key: 'closed', value: true },
    { do: 'record', task: 'r00' },
  ],
};

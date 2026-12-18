import type { Experiment, Step, Task } from '../types.ts';
import { SUPPLY_5V, level, outputDiagram, pinTask } from './digital.ts';

/** A and B, and the sum and carry of a half adder: an XOR for the sum and an AND for the carry. */
const ROWS = [
  { a: 1, b: 1, sum: 0, carry: 1 },
  { a: 0, b: 1, sum: 1, carry: 0 },
  { a: 1, b: 0, sum: 1, carry: 0 },
  { a: 0, b: 0, sum: 0, carry: 0 },
] as const;

const tasks: Task[] = ROWS.flatMap((r) => {
  const requires = [level('SW1', r.a), level('SW2', r.b)];
  const setup = `Set A to ${r.a} and B to ${r.b}: a closed switch is a 0 and an open one is a 1.`;
  return [
    pinTask({
      id: `s${r.a}${r.b}`,
      label: `Sum with A = ${r.a} and B = ${r.b}`,
      meter: 'DMM1',
      pin: 'U1.3',
      high: r.sum === 1,
      setup,
      requires,
    }),
    pinTask({
      id: `c${r.a}${r.b}`,
      label: `Carry with A = ${r.a} and B = ${r.b}`,
      meter: 'DMM2',
      pin: 'U2.3',
      high: r.carry === 1,
      setup,
      requires,
    }),
  ];
});

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push the 7486 (U1) into the breadboard at f1, the 7408 (U2) at f20, and the switches at a40 and a50.',
    why: 'The 7486 holds XOR gates and the 7408 AND gates. Each package straddles the gap of the board.',
    hint: 'Choose each part in the Objects list and type its hole in the hole field. Pin 1 of U1 is at f1 and pin 1 of U2 at f20.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'partPlaced', ref: 'U1', on: 'board' },
        { kind: 'partPlaced', ref: 'U2', on: 'board' },
        { kind: 'partPlaced', ref: 'SW1', on: 'board' },
        { kind: 'partPlaced', ref: 'SW2', on: 'board' },
      ],
    },
  },
  {
    id: 'supply',
    text: 'Set the supply to 5 V and connect it to both ICs: plus to pin 14 and minus to pin 7 of each.',
    why: 'Each IC has its own supply pins. An IC with none connected does nothing.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'PSU1.POS', b: 'U1.14' },
        { kind: 'joined', a: 'PSU1.NEG', b: 'U1.7' },
        { kind: 'joined', a: 'PSU1.POS', b: 'U2.14' },
        { kind: 'joined', a: 'PSU1.NEG', b: 'U2.7' },
      ],
    },
  },
  {
    id: 'inputs',
    text: 'Join input A to pins 1 of both ICs and input B to pins 2 of both, and connect SW1 between A and ground and SW2 between B and ground.',
    why: 'Both gates see the same two inputs. A sum and a carry are two functions of the same pair of bits.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'SW1.1', b: 'U1.1' },
        { kind: 'joined', a: 'SW1.1', b: 'U2.1' },
        { kind: 'joined', a: 'SW1.2', b: 'PSU1.NEG' },
        { kind: 'joined', a: 'SW2.1', b: 'U1.2' },
        { kind: 'joined', a: 'SW2.1', b: 'U2.2' },
        { kind: 'joined', a: 'SW2.2', b: 'PSU1.NEG' },
      ],
    },
  },
  {
    id: 'meters',
    text: 'Put DMM1 on DC volts between pin 3 of U1, the sum, and ground, and DMM2 between pin 3 of U2, the carry, and ground.',
    why: 'The two outputs are read together, so that a row of the table is read without changing a lead.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'meterMode', instrument: 'DMM1', mode: 'vdc' },
        { kind: 'meterMode', instrument: 'DMM2', mode: 'vdc' },
        { kind: 'joined', a: 'DMM1.VΩ', b: 'U1.3' },
        { kind: 'joined', a: 'DMM1.COM', b: 'PSU1.NEG' },
        { kind: 'joined', a: 'DMM2.VΩ', b: 'U2.3' },
        { kind: 'joined', a: 'DMM2.COM', b: 'PSU1.NEG' },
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
    text: 'For each of the four combinations of A and B, record the sum and the carry.',
    why: 'Read as numbers, the carry and the sum make A + B in two bits: 1 + 1 is 10.',
    done: { kind: 'all', checks: tasks.map((t) => ({ kind: 'recorded', task: t.id }) as const) },
  },
];

export const halfAdder: Experiment = {
  slug: 'half-adder',
  title: 'A half adder from two gates',
  group: 'digital',
  level: 2,
  minutes: 40,
  objective:
    'Build a half adder from an XOR gate and an AND gate, measure its sum and carry for every pair of inputs, and see that together they add two one-bit numbers.',
  theory: [
    {
      kind: 'p',
      text: 'Adding two bits gives a sum bit and a carry bit. The sum is 1 when the bits differ, which is the exclusive OR of them. The carry is 1 when both are 1, which is the AND of them.',
    },
    { kind: 'math', latex: 'S = A \\oplus B \\qquad C = A \\cdot B' },
    {
      kind: 'p',
      text: 'The 7486 is four XOR gates in one package and the 7408 is four AND gates. Only one of each is used.',
    },
  ],
  requires: {
    parts: ['7486 quad XOR', '7408 quad AND', '2 × Switch'],
    instruments: ['DC power supply', '2 × Digital multimeter'],
  },
  diagram: outputDiagram('half-adder', 'The output of one gate of the adder'),
  bench: {},
  compare: false,
  start: [
    { do: 'instrument', type: 'psu', ref: 'PSU1' },
    { do: 'instrument', type: 'dmm', ref: 'DMM1' },
    { do: 'instrument', type: 'dmm', ref: 'DMM2' },
    { do: 'part', type: 'ic-dip14', ref: 'U1', x: -300, y: 130, set: { device: '7486' } },
    { do: 'part', type: 'ic-dip14', ref: 'U2', x: -250, y: 130, set: { device: '7408' } },
    { do: 'part', type: 'switch', ref: 'SW1', x: -200, y: 130 },
    { do: 'part', type: 'switch', ref: 'SW2', x: -150, y: 130 },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'Sum and carry of the half adder',
      columns: [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
        { id: 's', label: 'Sum', unit: 'V' },
        { id: 'c', label: 'Carry', unit: 'V' },
        { id: 'bits', label: 'Carry, sum' },
      ],
      rows: ROWS.map((r) => ({
        label: `A = ${r.a}, B = ${r.b}`,
        cells: {
          a: { kind: 'text', text: String(r.a) },
          b: { kind: 'text', text: String(r.b) },
          s: { kind: 'task', task: `s${r.a}${r.b}` },
          c: { kind: 'task', task: `c${r.a}${r.b}` },
          bits: { kind: 'text', text: `${r.carry}${r.sum}` },
        },
      })),
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'Read carry and sum as a two-bit number for each row. What does the circuit add?',
      answer: 'A and B as one-bit numbers: 0 + 0 = 00, 0 + 1 = 01, 1 + 0 = 01, 1 + 1 = 10.',
    },
    {
      id: 'q2',
      text: 'What would have to be added to add a third bit, the carry from a lower stage?',
      answer:
        'A second half adder for the sum with the incoming carry, and an OR gate to combine the two carries. That is a full adder.',
    },
  ],
  solution: [
    { do: 'seat', ref: 'U1', at: 'f1' },
    { do: 'seat', ref: 'U2', at: 'f20' },
    { do: 'seat', ref: 'SW1', at: 'a40' },
    { do: 'seat', ref: 'SW2', at: 'a50' },
    { do: 'set', ref: 'PSU1', key: 'voltage', value: 5 },
    { do: 'lead', from: 'PSU1.POS', to: 'T+1' },
    { do: 'lead', from: 'PSU1.NEG', to: 'T-1' },
    { do: 'lead', from: 'T+2', to: 'a1' },
    { do: 'lead', from: 'T+3', to: 'a20' },
    { do: 'lead', from: 'T-2', to: 'g7' },
    { do: 'lead', from: 'T-3', to: 'g26' },
    { do: 'lead', from: 'b40', to: 'h1' },
    { do: 'lead', from: 'c40', to: 'h20' },
    { do: 'lead', from: 'b42', to: 'T-4' },
    { do: 'lead', from: 'b50', to: 'h2' },
    { do: 'lead', from: 'c50', to: 'h21' },
    { do: 'lead', from: 'b52', to: 'T-5' },
    { do: 'lead', from: 'DMM1.VΩ', to: 'h3' },
    { do: 'lead', from: 'DMM1.COM', to: 'T-6' },
    { do: 'lead', from: 'DMM2.VΩ', to: 'h22' },
    { do: 'lead', from: 'DMM2.COM', to: 'T-7' },
    { do: 'set', ref: 'PSU1', key: 'power', value: true },
    { do: 'set', ref: 'PSU1', key: 'output', value: true },
    { do: 'record', task: 's11' },
    { do: 'record', task: 'c11' },
    { do: 'set', ref: 'SW1', key: 'closed', value: true },
    { do: 'record', task: 's01' },
    { do: 'record', task: 'c01' },
    { do: 'set', ref: 'SW1', key: 'closed', value: false },
    { do: 'set', ref: 'SW2', key: 'closed', value: true },
    { do: 'record', task: 's10' },
    { do: 'record', task: 'c10' },
    { do: 'set', ref: 'SW1', key: 'closed', value: true },
    { do: 'record', task: 's00' },
    { do: 'record', task: 'c00' },
  ],
};

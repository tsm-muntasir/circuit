import type { Check, Experiment, Step, Task } from '../types.ts';
import { SUPPLY_5V, level, outputDiagram, pinTask } from './digital.ts';

/** The outputs of the 7493, least significant first: the pin of each and the meter that reads it. */
const BITS = [
  { name: 'QA', pin: 'U1.12', meter: 'DMM1' },
  { name: 'QB', pin: 'U1.9', meter: 'DMM2' },
  { name: 'QC', pin: 'U1.8', meter: 'DMM3' },
  { name: 'QD', pin: 'U1.11', meter: 'DMM4' },
] as const;

/** The counts that are read, and how many pulses of the clock each is after the one before. */
const COUNTS = [5, 10] as const;

const tasks: Task[] = COUNTS.flatMap((count) =>
  BITS.map((bit, n) => {
    const high = ((count >> n) & 1) === 1;
    const requires: Check[] = [
      level('SW1', 1),
      { kind: 'partValue', ref: 'U1', key: 'state', within: [count, count] },
    ];
    return pinTask({
      id: `n${count}${bit.name}`,
      label: `${bit.name} when the count is ${count}`,
      meter: bit.meter,
      pin: bit.pin,
      high,
      setup: `Give the clock pulses until the count is ${count}, which is ${count.toString(2).padStart(4, '0')} in binary: close SW1 and open it again for each.`,
      requires,
    });
  }),
);

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push the 7493 (U1) into the breadboard at f1, and the switch SW1 at a20.',
    why: 'The 7493 is a four-bit binary counter: four flip-flops in one package, the first separate from the other three.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'partPlaced', ref: 'U1', on: 'board' },
        { kind: 'partPlaced', ref: 'SW1', on: 'board' },
      ],
    },
  },
  {
    id: 'supply',
    text: 'Set the supply to 5 V and connect it: plus to pin 5 of U1, minus to pin 10.',
    why: 'This package has its supply on different pins from the gates: 5 and 10, not 14 and 7. Every data sheet says where.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'PSU1.POS', b: 'U1.5' },
        { kind: 'joined', a: 'PSU1.NEG', b: 'U1.10' },
      ],
    },
  },
  {
    id: 'count',
    text: 'Join the output QA (pin 12) to the second clock input CKB (pin 1), and join both reset inputs, pins 2 and 3, to ground.',
    why: 'The first flip-flop counts the clock on CKA. The other three count on CKB, so joining QA to CKB makes one four-bit counter. The reset inputs clear the count when both are high, so they are held low.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'U1.12', b: 'U1.1' },
        { kind: 'joined', a: 'U1.2', b: 'PSU1.NEG' },
        { kind: 'joined', a: 'U1.3', b: 'PSU1.NEG' },
      ],
    },
  },
  {
    id: 'clock',
    text: 'Connect SW1 between the clock input CKA, pin 14, and ground.',
    why: 'This counter counts on the falling edge of its clock. Closing the switch is the falling edge, and the count goes up as it closes.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'SW1.1', b: 'U1.14' },
        { kind: 'joined', a: 'SW1.2', b: 'PSU1.NEG' },
      ],
    },
  },
  {
    id: 'meters',
    text: 'Put DMM1 to DMM4 on DC volts, each from one output, QA to QD, to ground, and switch the supply on.',
    why: 'The four outputs are the four bits of the count. They are read together so that the count can be read at once.',
    done: {
      kind: 'all',
      checks: [
        ...BITS.flatMap((b) => [
          { kind: 'meterMode', instrument: b.meter, mode: 'vdc' } as const,
          { kind: 'joined', a: `${b.meter}.VΩ`, b: b.pin } as const,
          { kind: 'joined', a: `${b.meter}.COM`, b: 'PSU1.NEG' } as const,
        ]),
        SUPPLY_5V,
      ],
    },
  },
  {
    id: 'read',
    text: 'Pulse the clock five times and record the four outputs. Pulse it five times more and record them again.',
    why: 'The four voltages are four bits. QA is the least significant: 5 is 0101 and 10 is 1010.',
    done: { kind: 'all', checks: tasks.map((t) => ({ kind: 'recorded', task: t.id }) as const) },
  },
];

const pulse = (): Experiment['solution'] => [
  { do: 'set', ref: 'SW1', key: 'closed', value: true },
  { do: 'set', ref: 'SW1', key: 'closed', value: false },
];

export const binaryCounter: Experiment = {
  slug: 'binary-counter',
  title: 'A four-bit binary counter',
  group: 'digital',
  level: 3,
  minutes: 45,
  objective:
    'Count the pulses of a switch with a 7493 binary counter, read its four outputs with four meters, and see that they are the count in binary.',
  theory: [
    {
      kind: 'p',
      text: 'A counter is a chain of flip-flops each of which toggles when the one before it falls from 1 to 0. Four of them count from 0 to 15 and start again.',
    },
    { kind: 'math', latex: 'N = 8\\,Q_D + 4\\,Q_C + 2\\,Q_B + Q_A' },
    {
      kind: 'p',
      text: 'The 7493 has a first flip-flop on CKA and three more on CKB. They are joined outside the package by a lead from QA to CKB, which also shows that the counter is a chain.',
    },
  ],
  requires: {
    parts: ['7493 binary counter', 'Switch'],
    instruments: ['DC power supply', '4 × Digital multimeter'],
  },
  diagram: outputDiagram('binary-counter', 'The output of one stage of the counter'),
  bench: {},
  compare: false,
  start: [
    { do: 'instrument', type: 'psu', ref: 'PSU1' },
    { do: 'instrument', type: 'dmm', ref: 'DMM1' },
    { do: 'instrument', type: 'dmm', ref: 'DMM2' },
    { do: 'instrument', type: 'dmm', ref: 'DMM3' },
    { do: 'instrument', type: 'dmm', ref: 'DMM4' },
    { do: 'part', type: 'ic-dip14', ref: 'U1', x: -300, y: 130, set: { device: '7493' } },
    { do: 'part', type: 'switch', ref: 'SW1', x: -250, y: 130 },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'The outputs at two counts',
      columns: BITS.map((b) => ({ id: b.name, label: b.name, unit: 'V' })),
      rows: COUNTS.map((count) => ({
        label: `Count ${count}`,
        cells: Object.fromEntries(
          BITS.map((b) => [b.name, { kind: 'task', task: `n${count}${b.name}` }]),
        ),
      })),
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'The outputs read QD QC QB QA = 1 0 1 0. What is the count?',
      answer: '10: 8 + 2.',
    },
    {
      id: 'q2',
      text: 'How many pulses bring the counter back to 0, and what does QD do then?',
      answer: 'Sixteen. QD goes from 1 to 0 on the pulse that returns the count to 0.',
    },
  ],
  solution: [
    { do: 'seat', ref: 'U1', at: 'f1' },
    { do: 'seat', ref: 'SW1', at: 'a20' },
    { do: 'set', ref: 'PSU1', key: 'voltage', value: 5 },
    { do: 'lead', from: 'PSU1.POS', to: 'T+1' },
    { do: 'lead', from: 'PSU1.NEG', to: 'T-1' },
    { do: 'lead', from: 'T+2', to: 'h5' },
    { do: 'lead', from: 'T-2', to: 'a5' },
    { do: 'lead', from: 'a3', to: 'h1' },
    { do: 'lead', from: 'T-3', to: 'h2' },
    { do: 'lead', from: 'T-4', to: 'h3' },
    { do: 'lead', from: 'b20', to: 'b1' },
    { do: 'lead', from: 'b22', to: 'T-5' },
    { do: 'lead', from: 'DMM1.VΩ', to: 'b3' },
    { do: 'lead', from: 'DMM1.COM', to: 'T-6' },
    { do: 'lead', from: 'DMM2.VΩ', to: 'b6' },
    { do: 'lead', from: 'DMM2.COM', to: 'T-7' },
    { do: 'lead', from: 'DMM3.VΩ', to: 'b7' },
    { do: 'lead', from: 'DMM3.COM', to: 'T-8' },
    { do: 'lead', from: 'DMM4.VΩ', to: 'b4' },
    { do: 'lead', from: 'DMM4.COM', to: 'T-9' },
    { do: 'set', ref: 'PSU1', key: 'power', value: true },
    { do: 'set', ref: 'PSU1', key: 'output', value: true },
    ...Array.from({ length: 5 }, pulse).flat(),
    ...BITS.map((b) => ({ do: 'record', task: `n5${b.name}` }) as const),
    ...Array.from({ length: 5 }, pulse).flat(),
    ...BITS.map((b) => ({ do: 'record', task: `n10${b.name}` }) as const),
  ],
};

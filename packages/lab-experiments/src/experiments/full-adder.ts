import type { Experiment, SolutionStep, Step, Task } from '../types.ts';
import {
  LA,
  PSU,
  inputCheck,
  inputStep,
  joinStep,
  leadsOf,
  levelDiagram,
  recordedAll,
  supply5,
  supplySteps,
  wire,
  wordTask,
} from './digKit.ts';
import type { PartSeat } from './digKit.ts';

/** A full adder of two XOR gates, two AND gates and an OR gate: the sum and the carry out of A + B + Cin. */
const SEATS: PartSeat[] = [
  { ref: 'U1', type: 'ic', at: 'f1' },
  { ref: 'U2', type: 'ic', at: 'f10' },
  { ref: 'U3', type: 'ic', at: 'f19' },
  { ref: 'SW1', type: 'switch', at: 'a28' },
  { ref: 'SW2', type: 'switch', at: 'a34' },
  { ref: 'SW3', type: 'switch', at: 'a40' },
];

const NETS = [
  ['PSU1.POS', '+', 'U1.14', 'U2.14', 'U3.14'],
  ['PSU1.NEG', '-', 'U1.7', 'U2.7', 'U3.7', 'SW1.2', 'SW2.2', 'SW3.2', 'LA1.GND'],
  // 2 A, 3 B, 4 Cin
  ['SW1.1', 'U1.1', 'U2.1'],
  ['SW2.1', 'U1.2', 'U2.2'],
  ['SW3.1', 'U1.5', 'U2.5'],
  // 5 the half sum A xor B, which the second XOR and the second AND take
  ['U1.3', 'U1.4', 'U2.4'],
  // 6 and 7 the two carries to the OR gate
  ['U2.3', 'U3.1'],
  ['U2.6', 'U3.2'],
  // 8 the sum and 9 the carry out to the analyzer
  ['U1.6', 'LA1.CH0'],
  ['U3.3', 'LA1.CH1'],
] as const;

const wired = wire(SEATS, NETS);

const ROWS = Array.from(
  { length: 8 },
  (_, k) => [k & 1, (k >> 1) & 1, (k >> 2) & 1] as [0 | 1, 0 | 1, 0 | 1],
);
const id = (a: number, b: number, c: number): string => `w${a}${b}${c}`;

const tasks: Task[] = ROWS.map(([a, b, c]) =>
  wordTask({
    id: id(a, b, c),
    label: `Carry out and sum (as the number Cout, S) with A = ${a}, B = ${b} and Cin = ${c}`,
    channels: [
      { channel: 0, at: 'U1.6' },
      { channel: 1, at: 'U3.3' },
    ],
    ground: 'PSU1.NEG',
    expected: `fa('word',${a},${b},${c})`,
    requires: [inputCheck('SW1', a), inputCheck('SW2', b), inputCheck('SW3', c), supply5],
    setup: `Set A to ${a}, B to ${b} and Cin to ${c} (a closed switch is a 0).`,
  }),
);

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push a 7486 (U1, XOR gates) into the breadboard at f1, a 7408 (U2, AND gates) at f10, a 7432 (U3, OR gates) at f19, and the switches at a28, a34 and a40.',
    why: 'A full adder adds three bits: A, B and the carry in from the stage below. It is two half adders and an OR gate.',
    done: {
      kind: 'all',
      checks: SEATS.map((s) => ({ kind: 'partPlaced', ref: s.ref, on: 'board' }) as const),
    },
  },
  joinStep(
    'supply',
    'Set the supply to 5 V and join it to pin 14 and pin 7 of the three ICs, the switches and the analyzer ground.',
    'Each package has its own supply pins.',
    wired,
    [0, 1],
    [supply5],
  ),
  joinStep(
    'inputs',
    'Join A (SW1) to pin 1 of U1 and pin 1 of U2, B (SW2) to pin 2 of both, and the carry in (SW3) to pin 5 of both.',
    'A and B go to the first half adder, an XOR for the sum and an AND for the carry. The carry in is added to its sum by the second half adder.',
    wired,
    [2, 3, 4],
  ),
  joinStep(
    'adders',
    'Join pin 3 of U1 (A xor B) to pin 4 of U1 and pin 4 of U2: the second XOR and AND. Join the carries, pin 3 and pin 6 of U2, to the inputs of the OR gate, pins 1 and 2 of U3.',
    'The sum is A xor B xor Cin. The carry out is 1 if A and B are both 1, or if the first sum and Cin are: A·B + (A xor B)·Cin.',
    wired,
    [5, 6, 7],
  ),
  joinStep(
    'outputs',
    'Take the sum, pin 6 of U1, to input 0 of the analyzer and the carry out, pin 3 of U3, to input 1.',
    'Read together, the carry out and the sum are a two-bit number: the sum of the three input bits.',
    wired,
    [8, 9],
  ),
  {
    id: 'table',
    text: 'For each of the eight settings of A, B and Cin, record the word of the carry out and the sum.',
    why: 'The word is Cout, S read as a binary number. It is also the number of the inputs that are 1: 0, 1, 2 or 3.',
    done: recordedAll(ROWS.map(([a, b, c]) => id(a, b, c))),
  },
];

const solution: SolutionStep[] = [
  ...SEATS.map((s) => ({ do: 'seat', ref: s.ref, at: s.at }) as const),
  ...supplySteps(),
  ...leadsOf(wired, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]),
  ...ROWS.flatMap(([a, b, c]) => [
    inputStep('SW1', a),
    inputStep('SW2', b),
    inputStep('SW3', c),
    { do: 'record', task: id(a, b, c) } as const,
  ]),
];

export const fullAdder: Experiment = {
  slug: 'full-adder',
  title: 'A full adder from five gates',
  group: 'digital',
  level: 3,
  minutes: 50,
  objective:
    'Build a full adder from two XOR gates, two AND gates and an OR gate, and read its sum and carry out for all eight settings of its three inputs with a logic analyzer: they are the binary number A + B + Cin.',
  theory: [
    {
      kind: 'p',
      text: 'Two half adders and an OR gate add three bits. The first half adder gives S1 = A xor B and C1 = A and B. The second adds the carry in: S = S1 xor Cin and C2 = S1 and Cin. The carry out is C1 or C2.',
    },
    {
      kind: 'math',
      latex:
        'S = A \\oplus B \\oplus C_{in}, \\qquad C_{out} = A\\cdot B + (A \\oplus B)\\cdot C_{in}',
    },
    {
      kind: 'p',
      text: 'The carry out is the high bit and the sum the low bit of A + B + Cin, so the analyzer’s word, input 1 as the high bit, is the number of inputs that are 1. Four full adders in a row, each carry out into the next carry in, add two four-bit numbers.',
    },
  ],
  requires: {
    parts: ['7486 quad XOR', '7408 quad AND', '7432 quad OR', '3 × Switch'],
    instruments: ['DC power supply', 'Logic analyzer'],
  },
  diagram: levelDiagram('full-adder', 'The output of one gate as a circuit'),
  reference: 'topology',
  compare: false,
  bench: {},
  start: [
    { do: 'instrument', type: 'psu', ref: PSU },
    { do: 'instrument', type: 'la', ref: LA },
    { do: 'part', type: 'ic-dip14', ref: 'U1', x: -330, y: 130, set: { device: '7486' } },
    { do: 'part', type: 'ic-dip14', ref: 'U2', x: -280, y: 130, set: { device: '7408' } },
    { do: 'part', type: 'ic-dip14', ref: 'U3', x: -230, y: 130, set: { device: '7432' } },
    { do: 'part', type: 'switch', ref: 'SW1', x: -180, y: 130 },
    { do: 'part', type: 'switch', ref: 'SW2', x: -130, y: 130 },
    { do: 'part', type: 'switch', ref: 'SW3', x: -80, y: 130 },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'Sum and carry of the full adder',
      columns: [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
        { id: 'c', label: 'Cin' },
        { id: 'sum', label: 'A + B + Cin' },
        { id: 'word', label: 'Word read (Cout, S)' },
        { id: 'expected', label: 'Word expected' },
      ],
      rows: ROWS.map(([a, b, c]) => ({
        label: `A = ${a}, B = ${b}, Cin = ${c}`,
        cells: {
          a: { kind: 'text', text: String(a) },
          b: { kind: 'text', text: String(b) },
          c: { kind: 'text', text: String(c) },
          sum: { kind: 'text', text: String(a + b + c) },
          word: { kind: 'task', task: id(a, b, c) },
          expected: { kind: 'expected', task: id(a, b, c) },
        },
      })),
    },
  ],
  expectedObservations: [
    'With one input at 1 the word is 1 (sum 1, carry 0); with two at 1 it is 2 (sum 0, carry 1); with all three at 1 it is 3.',
    'The word is the number of inputs that are 1, which is what a full adder adds.',
  ],
  equations: [
    { label: 'Sum', latex: 'S = A \\oplus B \\oplus C_{in}' },
    { label: 'Carry out', latex: 'C_{out} = A B + (A \\oplus B) C_{in}' },
  ],
  analysis: [
    {
      kind: 'p',
      text: 'Compare the word read with the sum of the inputs in the table: they are equal in all eight rows. The carry out is high only when two or three of the inputs are high.',
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'How many full adders add two eight-bit numbers?',
      answer: 'Eight, each carry out joined to the next carry in. The first carry in is 0.',
    },
    {
      id: 'q2',
      text: 'Which row has a carry out of 1 and a sum of 1?',
      answer: 'A = B = Cin = 1: 1 + 1 + 1 = 3, which is 11 in binary.',
    },
    {
      id: 'q3',
      text: 'What does the carry do to the speed of a long adder?',
      answer:
        'It has to ripple through every stage, three gate delays or so at each: an eight-bit adder is not settled until the carry has gone through all eight. Fast adders compute the carries ahead.',
    },
  ],
  solution,
};

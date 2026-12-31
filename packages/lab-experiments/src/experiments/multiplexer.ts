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

/** One half of a 74153: four data inputs fixed at 1, 0, 1, 1 and an address from two switches. */
const SEATS: PartSeat[] = [
  { ref: 'U1', type: 'ic', at: 'f1', pins: 16 },
  { ref: 'SW1', type: 'switch', at: 'a22' },
  { ref: 'SW2', type: 'switch', at: 'a28' },
];

/** Data inputs 1C0 to 1C3 are pins 6, 5, 4, 3. The pattern is D0 = 1, D1 = 0, D2 = 1, D3 = 1: the number 13 (D0 the low bit). */
const PATTERN = 13;

const NETS = [
  // 0 the supply, 1 the ground
  ['PSU1.POS', '+', 'U1.16'],
  ['PSU1.NEG', '-', 'U1.8', 'SW1.2', 'SW2.2', 'LA1.GND'],
  // 2 the data inputs that are 1 (pins 6, 4, 3), 3 the strobe (pin 1) and the data input that is 0 (pin 5)
  ['+', 'U1.6', 'U1.4', 'U1.3'],
  ['-', 'U1.1', 'U1.5'],
  // 4 address bit A (pin 14), 5 address bit B (pin 2)
  ['SW1.1', 'U1.14'],
  ['SW2.1', 'U1.2'],
  // 6 the output
  ['U1.7', 'LA1.CH0'],
] as const;

const wired = wire(SEATS, NETS);
const ADDRESSES = [0, 1, 2, 3] as const;

const tasks: Task[] = ADDRESSES.map((n) =>
  wordTask({
    id: `y${n}`,
    label: `Output of the multiplexer at address ${n} (B = ${n >> 1}, A = ${n & 1})`,
    channels: [{ channel: 0, at: 'U1.7' }],
    ground: 'PSU1.NEG',
    expected: `mux(${n},${PATTERN})`,
    requires: [inputCheck('SW1', (n & 1) as 0 | 1), inputCheck('SW2', (n >> 1) as 0 | 1), supply5],
    setup: `Set A to ${n & 1} and B to ${n >> 1} (a closed switch is a 0).`,
  }),
);

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push the 74153 (U1, two multiplexers of four lines to one) into the breadboard at f1 and the switches at a22 and a28.',
    why: 'A multiplexer passes one of its data inputs to the output, the one the address says. Only the first of the two selectors is used.',
    done: {
      kind: 'all',
      checks: SEATS.map((s) => ({ kind: 'partPlaced', ref: s.ref, on: 'board' }) as const),
    },
  },
  joinStep(
    'supply',
    'Set the supply to 5 V. Join its plus to pin 16 and its minus to pin 8. Join the strobe, pin 1, to ground so that the selector is on.',
    'The strobe is active low: held high it forces the output to 0.',
    wired,
    [0, 1, 3],
    [supply5, { kind: 'joined', a: 'U1.1', b: 'PSU1.NEG' }],
  ),
  joinStep(
    'data',
    'Fix the four data inputs: pins 6 (D0), 4 (D2) and 3 (D3) to the supply plus, and pin 5 (D1) to ground. The data word is D3 D2 D1 D0 = 1101.',
    'The data are fixed so that the output at each address is known from the pattern alone: the multiplexer only picks.',
    wired,
    [2],
    [
      { kind: 'joined', a: 'U1.6', b: 'PSU1.POS' },
      { kind: 'joined', a: 'U1.5', b: 'PSU1.NEG' },
    ],
  ),
  joinStep(
    'address',
    'Join the switch SW1 to the address input A, pin 14, and SW2 to B, pin 2, and the output, pin 7, to input 0 of the analyzer.',
    'The address is the number 2B + A: with both switches closed it is 0.',
    wired,
    [4, 5, 6],
  ),
  {
    id: 'table',
    text: 'Record the output at each of the four addresses.',
    why: 'The output at address n is the data bit Dn: 1, 0, 1, 1 for n = 0, 1, 2, 3.',
    done: recordedAll(ADDRESSES.map((n) => `y${n}`)),
  },
];

const solution: SolutionStep[] = [
  ...SEATS.map((s) => ({ do: 'seat', ref: s.ref, at: s.at }) as const),
  ...supplySteps(),
  ...leadsOf(wired, [0, 1, 2, 3, 4, 5, 6]),
  ...ADDRESSES.flatMap((n) => [
    inputStep('SW1', (n & 1) as 0 | 1),
    inputStep('SW2', (n >> 1) as 0 | 1),
    { do: 'record', task: `y${n}` } as const,
  ]),
];

export const multiplexer: Experiment = {
  slug: 'multiplexer',
  title: 'A four-line multiplexer',
  group: 'digital',
  level: 2,
  minutes: 35,
  objective:
    'Select one of four data inputs with a 74153 multiplexer by an address from two switches, and read its output at each address with a logic analyzer.',
  theory: [
    {
      kind: 'p',
      text: 'A multiplexer is a switch controlled by a number. With two address bits it connects one of four inputs to its output: Y = D0 when the address is 0, D1 when it is 1, D2 when it is 2 and D3 when it is 3. In gates it is four AND gates, each enabled by one address, and an OR gate.',
    },
    { kind: 'math', latex: 'Y = \\bar B\\bar A D_0 + \\bar B A D_1 + B\\bar A D_2 + B A D_3' },
    {
      kind: 'p',
      text: 'Used the other way round, with the data on the enable and the address selecting an output, the same idea is a demultiplexer: a decoder with an enable input (the next experiment).',
    },
  ],
  requires: {
    parts: ['74153 dual 4-to-1 multiplexer', '2 × Switch'],
    instruments: ['DC power supply', 'Logic analyzer'],
  },
  diagram: levelDiagram('multiplexer', 'The output of one gate as a circuit'),
  reference: 'topology',
  compare: false,
  bench: {},
  start: [
    { do: 'instrument', type: 'psu', ref: PSU },
    { do: 'instrument', type: 'la', ref: LA },
    { do: 'part', type: 'ic-dip16', ref: 'U1', x: -330, y: 130, set: { device: '74153' } },
    { do: 'part', type: 'switch', ref: 'SW1', x: -280, y: 130 },
    { do: 'part', type: 'switch', ref: 'SW2', x: -230, y: 130 },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'Output of the multiplexer by address',
      columns: [
        { id: 'a', label: 'Address' },
        { id: 'd', label: 'Data input chosen' },
        { id: 'y', label: 'Y read' },
        { id: 'e', label: 'Y expected' },
      ],
      rows: ADDRESSES.map((n) => ({
        label: `Address ${n}`,
        cells: {
          a: { kind: 'text', text: `${n >> 1}${n & 1}` },
          d: { kind: 'text', text: `D${n} = ${(PATTERN >> n) & 1}` },
          y: { kind: 'task', task: `y${n}` },
          e: { kind: 'expected', task: `y${n}` },
        },
      })),
    },
  ],
  expectedObservations: [
    'The output is 1 at addresses 0, 2 and 3 and 0 at address 1: it is the data bit that the address names.',
  ],
  equations: [{ label: 'Multiplexer', latex: 'Y = D_{2B + A}' }],
  analysis: [
    {
      kind: 'p',
      text: 'The data word was fixed as 1101. Reading Y at the four addresses gives the word back one bit at a time, D0 first: this is how a multiplexer turns a parallel word into a serial stream when the address counts.',
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'How many address bits does an eight-to-one multiplexer need?',
      answer: 'Three: 2^3 = 8.',
    },
    {
      id: 'q2',
      text: 'What does the output do when the strobe is high?',
      answer: 'It is forced to 0, whatever the address and the data.',
    },
    {
      id: 'q3',
      text: 'How can a multiplexer make any function of two variables?',
      answer:
        'Put the two variables on the address and tie each data input to 0 or 1 as the truth table says: the output at address n is the table’s value for the row n.',
    },
  ],
  solution,
};

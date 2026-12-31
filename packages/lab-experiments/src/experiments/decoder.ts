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

/** A 74138: three address inputs from switches, outputs low for the selected line, and the enable G2A as the data of a demultiplexer. */
const SEATS: PartSeat[] = [
  { ref: 'U1', type: 'ic', at: 'f1', pins: 16 },
  { ref: 'SW1', type: 'switch', at: 'a22' },
  { ref: 'SW2', type: 'switch', at: 'a28' },
  { ref: 'SW3', type: 'switch', at: 'a34' },
  { ref: 'SW4', type: 'switch', at: 'a40' },
];

const OUTPUT_PINS = [15, 14, 13, 12, 11, 10, 9, 7] as const;

const NETS = [
  // 0 the supply, and G1 (pin 6) high; 1 the ground, and G2B (pin 5) low
  ['PSU1.POS', '+', 'U1.16', 'U1.6'],
  ['PSU1.NEG', '-', 'U1.8', 'U1.5', 'SW1.2', 'SW2.2', 'SW3.2', 'SW4.2', 'LA1.GND'],
  // 2 to 4 the address A, B, C (pins 1, 2, 3); 5 the enable G2A (pin 4), which a switch takes low
  ['SW1.1', 'U1.1'],
  ['SW2.1', 'U1.2'],
  ['SW3.1', 'U1.3'],
  ['SW4.1', 'U1.4'],
  // 6 to 13 the eight outputs Y0 to Y7 to the eight inputs of the analyzer
  ...OUTPUT_PINS.map((p, i) => [`U1.${p}`, `LA1.CH${i}`]),
] as const;

const wired = wire(SEATS, NETS);
const CHANNELS = OUTPUT_PINS.map((p, i) => ({ channel: i, at: `U1.${p}` }));
const ADDRESSES = [0, 1, 2, 3, 4, 5, 6, 7] as const;
const bit = (n: number, i: number): 0 | 1 => ((n >> i) & 1) as 0 | 1;

const tasks: Task[] = [
  ...ADDRESSES.map((n) =>
    wordTask({
      id: `y${n}`,
      label: `The eight outputs, as one number, with the address ${n} and the decoder enabled`,
      channels: CHANNELS,
      ground: 'PSU1.NEG',
      expected: `dec(${n},8)`,
      requires: [
        inputCheck('SW1', bit(n, 0)),
        inputCheck('SW2', bit(n, 1)),
        inputCheck('SW3', bit(n, 2)),
        inputCheck('SW4', 0),
        supply5,
      ],
      setup: `Set the address to ${n} and close SW4, which takes G2A low.`,
    }),
  ),
  wordTask({
    id: 'demux1',
    label: 'The eight outputs with the address 5 and the data 1 on G2A (a demultiplexer)',
    channels: CHANNELS,
    ground: 'PSU1.NEG',
    expected: 'decDemux(5,8,1)',
    requires: [
      inputCheck('SW1', 1),
      inputCheck('SW2', 0),
      inputCheck('SW3', 1),
      inputCheck('SW4', 1),
      supply5,
    ],
    setup: 'Set the address to 5 and open SW4: the data on G2A is 1.',
  }),
  wordTask({
    id: 'demux0',
    label: 'The eight outputs with the address 5 and the data 0 on G2A',
    channels: CHANNELS,
    ground: 'PSU1.NEG',
    expected: 'decDemux(5,8,0)',
    requires: [
      inputCheck('SW1', 1),
      inputCheck('SW2', 0),
      inputCheck('SW3', 1),
      inputCheck('SW4', 0),
      supply5,
    ],
    setup: 'Set the address to 5 and close SW4: the data on G2A is 0.',
  }),
];

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push the 74138 (U1, three lines to eight) into the breadboard at f1 and the four switches at a22, a28, a34 and a40.',
    why: 'A decoder raises one of its outputs for each number on its address inputs. Here the selected output goes low and the others stay high.',
    done: {
      kind: 'all',
      checks: SEATS.map((s) => ({ kind: 'partPlaced', ref: s.ref, on: 'board' }) as const),
    },
  },
  joinStep(
    'supply',
    'Set the supply to 5 V. Join plus to pin 16 and to the enable G1 (pin 6), and minus to pin 8, to the enable G2B (pin 5), the switches and the analyzer ground.',
    'The decoder is on when G1 is high and G2A and G2B are both low. G2A is taken low by a switch in the next step.',
    wired,
    [0, 1],
    [supply5],
  ),
  joinStep(
    'address',
    'Join SW1 to the address input A (pin 1), SW2 to B (pin 2), SW3 to C (pin 3) and SW4 to the enable G2A (pin 4).',
    'The address is the number 4C + 2B + A. SW4 is the enable, and its level is the data when the decoder is used as a demultiplexer.',
    wired,
    [2, 3, 4, 5],
  ),
  joinStep(
    'outputs',
    'Take the outputs Y0 to Y7, pins 15, 14, 13, 12, 11, 10, 9 and 7, to the inputs 0 to 7 of the analyzer.',
    'The eight outputs are read together as one number with Y0 as the least significant bit.',
    wired,
    [6, 7, 8, 9, 10, 11, 12, 13],
  ),
  {
    id: 'table',
    text: 'With SW4 closed, record the word of the outputs at each of the eight addresses.',
    why: 'The selected output is low and the other seven are high, so the word is 255 less the weight of the selected line: 254 for address 0, 253 for address 1, and so on.',
    done: recordedAll(ADDRESSES.map((n) => `y${n}`)),
  },
  {
    id: 'demux',
    text: 'Set the address to 5 and read the outputs with SW4 open and then closed.',
    why: 'The decoder as a demultiplexer: the selected output, here Y5, follows the data on G2A, and every other output stays high.',
    done: recordedAll(['demux1', 'demux0']),
  },
];

const solution: SolutionStep[] = [
  ...SEATS.map((s) => ({ do: 'seat', ref: s.ref, at: s.at }) as const),
  ...supplySteps(),
  ...leadsOf(wired, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]),
  inputStep('SW4', 0),
  ...ADDRESSES.flatMap((n) => [
    inputStep('SW1', bit(n, 0)),
    inputStep('SW2', bit(n, 1)),
    inputStep('SW3', bit(n, 2)),
    { do: 'record', task: `y${n}` } as const,
  ]),
  // The address is now 7; set it to 5 and open SW4.
  inputStep('SW2', 0),
  inputStep('SW4', 1),
  { do: 'record', task: 'demux1' },
  inputStep('SW4', 0),
  { do: 'record', task: 'demux0' },
];

export const decoder: Experiment = {
  slug: 'decoder',
  title: 'A three-to-eight line decoder and demultiplexer',
  group: 'digital',
  level: 3,
  minutes: 45,
  objective:
    'Decode a three-bit address with a 74138 and read its eight outputs at every address with a logic analyzer, then use the enable input to carry data to the selected output as a demultiplexer.',
  theory: [
    {
      kind: 'p',
      text: 'A decoder has n address inputs and 2^n outputs, and makes exactly one output active for each address. The 74138 has active-low outputs: the selected one is 0 and the others are 1. It is enabled when G1 is high and G2A and G2B are low.',
    },
    {
      kind: 'math',
      latex:
        'Y_n = \\overline{(A,B,C = n)\\cdot G_1\\cdot \\overline{G_{2A}}\\cdot \\overline{G_{2B}}}',
    },
    {
      kind: 'p',
      text: 'With the address held and the data applied to an enable input, the selected output follows the data and the rest stay high: a demultiplexer. The decoder and the demultiplexer are the same circuit.',
    },
  ],
  requires: {
    parts: ['74138 3-to-8 decoder', '4 × Switch'],
    instruments: ['DC power supply', 'Logic analyzer'],
  },
  diagram: levelDiagram('decoder', 'The output of one gate as a circuit'),
  reference: 'topology',
  compare: false,
  bench: {},
  start: [
    { do: 'instrument', type: 'psu', ref: PSU },
    { do: 'instrument', type: 'la', ref: LA },
    { do: 'part', type: 'ic-dip16', ref: 'U1', x: -330, y: 130, set: { device: '74138' } },
    { do: 'part', type: 'switch', ref: 'SW1', x: -280, y: 130 },
    { do: 'part', type: 'switch', ref: 'SW2', x: -230, y: 130 },
    { do: 'part', type: 'switch', ref: 'SW3', x: -180, y: 130 },
    { do: 'part', type: 'switch', ref: 'SW4', x: -130, y: 130 },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'Outputs of the decoder by address',
      columns: [
        { id: 'a', label: 'Address (C B A)' },
        { id: 'word', label: 'Word read (Y7 … Y0)' },
        { id: 'e', label: 'Word expected' },
      ],
      rows: [
        ...ADDRESSES.map((n) => ({
          label: `Address ${n}`,
          cells: {
            a: { kind: 'text' as const, text: `${bit(n, 2)}${bit(n, 1)}${bit(n, 0)}` },
            word: { kind: 'task' as const, task: `y${n}` },
            e: { kind: 'expected' as const, task: `y${n}` },
          },
        })),
        {
          label: 'Address 5, data 1',
          cells: {
            a: { kind: 'text' as const, text: '101' },
            word: { kind: 'task' as const, task: 'demux1' },
            e: { kind: 'expected' as const, task: 'demux1' },
          },
        },
        {
          label: 'Address 5, data 0',
          cells: {
            a: { kind: 'text' as const, text: '101' },
            word: { kind: 'task' as const, task: 'demux0' },
            e: { kind: 'expected' as const, task: 'demux0' },
          },
        },
      ],
    },
  ],
  expectedObservations: [
    'At address 0 the word is 254, with only Y0 low; at address 7 it is 127, with only Y7 low.',
    'With the data 1 on G2A the decoder is off and every output is high: 255. With the data 0 the selected output, Y5, is low: 223.',
  ],
  equations: [
    { label: 'Decoder output', latex: 'Y_n = 0 \\iff (C B A)_2 = n \\text{ and enabled}' },
  ],
  analysis: [
    {
      kind: 'p',
      text: 'The expected words are 255 less the weight of the selected line: 254, 253, 251, 247, 239, 223, 191, 127. Read as a number the word falls from 254 to 127 as the address rises: the zero moves up the word one place a step.',
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'How is a 4-to-16 decoder made of 3-to-8 decoders?',
      answer:
        'Two of them, with the fourth address bit on the enables so that exactly one is on: it takes the high bit and selects which decoder of eight is active.',
    },
    {
      id: 'q2',
      text: 'Why does the demultiplexer’s output stay at 1 when the data is 1?',
      answer:
        'The decoder is enabled when G2A is low, so a high on G2A turns it off and every output is high. The selected output is low only when the data is low.',
    },
    {
      id: 'q3',
      text: 'How many outputs of the 74138 are low at any time?',
      answer: 'One, if it is enabled; none if it is not.',
    },
  ],
  solution,
};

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

/** A 7447 decoder from four switches (BCD) to a common-anode seven-segment display, read at its seven outputs by the analyzer. */
const SEATS: PartSeat[] = [
  { ref: 'U1', type: 'ic', at: 'f1', pins: 16 },
  { ref: 'DS1', type: 'sevenSegment', at: 'f12' },
  { ref: 'R1', type: 'resistor', at: 'a20' },
  { ref: 'SW1', type: 'switch', at: 'a46' },
  { ref: 'SW2', type: 'switch', at: 'a50' },
  { ref: 'SW3', type: 'switch', at: 'a54' },
  { ref: 'SW4', type: 'switch', at: 'a58' },
];

/** The outputs a to g of the 7447 are pins 13, 12, 11, 10, 9, 15, 14, and the segments of the display have the same letters. */
const SEGMENTS = [
  { seg: 'A', pin: 13 },
  { seg: 'B', pin: 12 },
  { seg: 'C', pin: 11 },
  { seg: 'D', pin: 10 },
  { seg: 'E', pin: 9 },
  { seg: 'F', pin: 15 },
  { seg: 'G', pin: 14 },
] as const;

const NETS = [
  // 0 the supply, and the lamp test, blanking and ripple-blanking inputs (pins 3, 4, 5) held high; the display's resistor
  ['PSU1.POS', '+', 'U1.16', 'U1.3', 'U1.4', 'U1.5', 'R1.A'],
  // 1 the ground
  ['PSU1.NEG', '-', 'U1.8', 'SW1.2', 'SW2.2', 'SW3.2', 'SW4.2', 'LA1.GND'],
  // 2 the common anode of the display, through the resistor
  ['R1.B', 'DS1.COM1'],
  // 3 to 9 the seven outputs to the segments and to the analyzer
  ...SEGMENTS.map((s, i) => [`U1.${s.pin}`, `DS1.${s.seg}`, `LA1.CH${i}`]),
  // 10 to 13 the four switches to A, B, C, D (pins 7, 1, 2, 6)
  ['SW1.1', 'U1.7'],
  ['SW2.1', 'U1.1'],
  ['SW3.1', 'U1.2'],
  ['SW4.1', 'U1.6'],
] as const;

const wired = wire(SEATS, NETS);
const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
const bit = (n: number, i: number): 0 | 1 => ((n >> i) & 1) as 0 | 1;
const SEGMENT_NAMES = 'abcdefg';
/** The segments that are lit for each digit, as the table of any seven-segment display gives them (for the page's table). */
const LIT = [
  'abcdef',
  'bc',
  'abdeg',
  'abcdg',
  'bcfg',
  'acdfg',
  'acdefg',
  'abc',
  'abcdefg',
  'abcdfg',
];

const tasks: Task[] = DIGITS.map((n) =>
  wordTask({
    id: `d${n}`,
    label: `The seven outputs a to g, as one number, with the digit ${n} on the inputs`,
    channels: SEGMENTS.map((s, i) => ({ channel: i, at: `U1.${s.pin}` })),
    ground: 'PSU1.NEG',
    expected: `segLow(${n})`,
    requires: [
      inputCheck('SW1', bit(n, 0)),
      inputCheck('SW2', bit(n, 1)),
      inputCheck('SW3', bit(n, 2)),
      inputCheck('SW4', bit(n, 3)),
      supply5,
    ],
    setup: `Set the inputs D C B A to ${n.toString(2).padStart(4, '0')} (an open switch is a 1).`,
  }),
);

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push the 7447 (U1) into the breadboard at f1, the display at f12, the resistor R1 (330 Ω) at a20 and the four switches at a46, a50, a54 and a58.',
    why: 'The 7447 turns a four-bit BCD number into the seven signals that light the segments of a display. Its outputs are active low, so the display has a common anode: it is lit by pulling its segment pins down.',
    done: {
      kind: 'all',
      checks: SEATS.map((s) => ({ kind: 'partPlaced', ref: s.ref, on: 'board' }) as const),
    },
  },
  joinStep(
    'supply',
    'Set the supply to 5 V and join its plus to pin 16 of the 7447 and to pins 3, 4 and 5 (lamp test, blanking and ripple blanking, all active low and so held high), and its minus to pin 8, the switches and the analyzer ground.',
    'The three control inputs are active low: left high they do nothing. The lamp test, held low, would light every segment.',
    wired,
    [0, 1],
    [supply5],
  ),
  joinStep(
    'display',
    'Join the supply plus through R1 to the common anode of the display, and the outputs a to g (pins 13, 12, 11, 10, 9, 15, 14) to the segments A to G. Take each output also to the analyzer: a to input 0, b to input 1, up to g on input 6.',
    'One resistor in the common anode limits the current of all the segments that are lit. A segment is lit when its output is low: the current goes from the supply through the resistor and the segment into the output.',
    wired,
    [2, 3, 4, 5, 6, 7, 8, 9],
  ),
  joinStep(
    'inputs',
    'Join the four switches to the inputs A (pin 7), B (pin 1), C (pin 2) and D (pin 6) of the 7447.',
    'The inputs are the digit in binary, D the high bit. An open switch is a 1.',
    wired,
    [10, 11, 12, 13],
  ),
  {
    id: 'table',
    text: 'For each digit from 0 to 9 set the four switches and record the word of the seven outputs.',
    why: 'A lit segment is a 0. The word has bit 0 for segment a and bit 6 for g, so the digit 8 (all lit) is 0 and the digit 1 (b and c lit) is 121.',
    done: recordedAll(DIGITS.map((n) => `d${n}`)),
  },
];

const solution: SolutionStep[] = [
  ...SEATS.map((s) => ({ do: 'seat', ref: s.ref, at: s.at }) as const),
  ...supplySteps(),
  ...leadsOf(wired, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]),
  // A switch is set only when it changes: all four start open (a 1), the digit 15.
  ...DIGITS.flatMap((n) => {
    const out: SolutionStep[] = [];
    const before = n === 0 ? 15 : n - 1;
    for (let i = 0; i < 4; i += 1)
      if (bit(n, i) !== bit(before, i))
        out.push(inputStep(['SW1', 'SW2', 'SW3', 'SW4'][i]!, bit(n, i)));
    out.push({ do: 'record', task: `d${n}` });
    return out;
  }),
];

export const sevenSegment: Experiment = {
  slug: 'seven-segment',
  title: 'A seven-segment display and its decoder',
  group: 'digital',
  level: 3,
  minutes: 50,
  objective:
    'Drive a common-anode seven-segment display from a 7447 decoder, set each digit from 0 to 9 on four switches, and read the seven segment outputs with a logic analyzer: a lit segment is a low output. Compare each word with the segments of the digit.',
  theory: [
    {
      kind: 'p',
      text: 'A seven-segment display lights some of the segments a to g to draw a digit. A decoder such as the 7447 takes the digit as four bits (BCD) and gives the segments that make it. Its outputs are active low and able to sink the current of a segment, so it drives a common-anode display: the anode of every segment is joined to the supply through a resistor, and a segment lights when its output is pulled low.',
    },
    {
      kind: 'math',
      latex: 'N = 8D + 4C + 2B + A, \\qquad \\text{segment lit} \\iff \\text{output} = 0',
    },
    {
      kind: 'p',
      text: 'The three control inputs are lamp test (low: all segments on), blanking input (low: all off) and ripple-blanking input (low: a zero is blanked). Held high they do nothing. The inputs 10 to 15 are not digits: this model shows nothing for them.',
    },
  ],
  requires: {
    parts: [
      '7447 BCD to seven-segment decoder',
      'Seven-segment display (common anode)',
      'Resistor 330 Ω',
      '4 × Switch',
    ],
    instruments: ['DC power supply', 'Logic analyzer'],
  },
  diagram: levelDiagram('seven-segment', 'The output of one gate as a circuit'),
  reference: 'topology',
  compare: false,
  bench: {},
  start: [
    { do: 'instrument', type: 'psu', ref: PSU },
    { do: 'instrument', type: 'la', ref: LA },
    { do: 'part', type: 'ic-dip16', ref: 'U1', x: -330, y: 130, set: { device: '7447' } },
    { do: 'part', type: 'seven-segment', ref: 'DS1', x: -280, y: 130, set: { common: 'anode' } },
    { do: 'part', type: 'resistor', ref: 'R1', x: -230, y: 130, set: { resistance: 330 } },
    { do: 'part', type: 'switch', ref: 'SW1', x: -180, y: 130 },
    { do: 'part', type: 'switch', ref: 'SW2', x: -130, y: 130 },
    { do: 'part', type: 'switch', ref: 'SW3', x: -80, y: 130 },
    { do: 'part', type: 'switch', ref: 'SW4', x: -30, y: 130 },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'Segments of the digits',
      columns: [
        { id: 'bcd', label: 'D C B A' },
        { id: 'lit', label: 'Segments lit' },
        { id: 'word', label: 'Word read (g … a)' },
        { id: 'expected', label: 'Word expected' },
      ],
      rows: DIGITS.map((n) => ({
        label: `Digit ${n}`,
        cells: {
          bcd: { kind: 'text', text: n.toString(2).padStart(4, '0') },
          lit: {
            kind: 'text',
            text: [...SEGMENT_NAMES].filter((s) => LIT[n]!.includes(s)).join(' '),
          },
          word: { kind: 'task', task: `d${n}` },
          expected: { kind: 'expected', task: `d${n}` },
        },
      })),
    },
  ],
  expectedObservations: [
    'The word for the digit 8 is 0: all seven outputs are low and all seven segments are lit.',
    'The word for the digit 1 is 121: only outputs b and c are low.',
    'The 6 has its top segment lit and the 9 its bottom one, as the 7447A draws them: the words are 2 and 16.',
  ],
  equations: [
    { label: 'Segment lit', latex: '\\text{output}_k = 0 \\iff k \\in \\text{segments}(N)' },
  ],
  analysis: [
    {
      kind: 'p',
      text: 'The expected word is 127 less the segments that are lit (a is 1, b is 2, c is 4, d is 8, e is 16, f is 32, g is 64). For the digit 7, segments a, b and c are lit: 127 − 7 = 120. Check the words in the table against the segments listed for each digit.',
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'Why is a resistor needed between the supply and the display?',
      answer:
        'A segment is a light-emitting diode: without a resistor its current is limited only by the 12 ohms of the output and the segment, far above what either can stand.',
    },
    {
      id: 'q2',
      text: 'Why is the digit 1 brighter than the digit 8 with one resistor in the common?',
      answer:
        'The resistor’s current is shared by the segments that are lit: two of them take the whole of it, seven take a seventh each. One resistor in each segment would give every segment the same.',
    },
    {
      id: 'q3',
      text: 'What changes for a common-cathode display?',
      answer:
        'The decoder must have active-high outputs (a 7448), and the common pin goes to ground: a segment is lit when its output is high.',
    },
  ],
  solution,
};

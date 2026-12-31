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

/** NOT and AND made of NAND gates only (a 7400), NOT and OR made of NOR gates only (a 7402). */
const SEATS: PartSeat[] = [
  { ref: 'U1', type: 'ic', at: 'f1' },
  { ref: 'U2', type: 'ic', at: 'f10' },
  { ref: 'SW1', type: 'switch', at: 'a20' },
  { ref: 'SW2', type: 'switch', at: 'a26' },
];

const NETS = [
  ['PSU1.POS', '+', 'U1.14', 'U2.14'],
  ['PSU1.NEG', '-', 'U1.7', 'U2.7', 'SW1.2', 'SW2.2', 'LA1.GND'],
  // 2 input A to the two NOT gates (U1 gate 1, U2 gate 1)
  ['SW1.1', 'U1.1', 'U1.2', 'U2.2', 'U2.3'],
  // 3 and 4: A and B to the NAND of the AND (U1 gate 2); 5 and 6: A and B to the NOR of the OR (U2 gate 2)
  ['U1.4', 'U1.1'],
  ['SW2.1', 'U1.5'],
  ['U2.5', 'U2.2'],
  ['U2.6', 'U1.5'],
  // 7 the NAND of A and B, which both inputs of the second NAND take; 8 the same for the NOR
  ['U1.6', 'U1.9', 'U1.10'],
  ['U2.4', 'U2.8', 'U2.9'],
  // 9 to 12 the four results to the analyzer
  ['U1.3', 'LA1.CH0'],
  ['U1.8', 'LA1.CH1'],
  ['U2.1', 'LA1.CH2'],
  ['U2.10', 'LA1.CH3'],
] as const;

const wired = wire(SEATS, NETS);

const ROWS = [
  [0, 0],
  [0, 1],
  [1, 0],
  [1, 1],
] as const;

const CHANNELS = [
  { channel: 0, at: 'U1.3' },
  { channel: 1, at: 'U1.8' },
  { channel: 2, at: 'U2.1' },
  { channel: 3, at: 'U2.10' },
] as const;

const tasks: Task[] = ROWS.map(([a, b]) =>
  wordTask({
    id: `w${a}${b}`,
    label: `NOT and AND from NAND gates, NOT and OR from NOR gates, with A = ${a} and B = ${b}, as one number`,
    channels: CHANNELS,
    ground: 'PSU1.NEG',
    expected: `gates(${a},${b},'NOT','AND','NOT','OR')`,
    requires: [inputCheck('SW1', a), inputCheck('SW2', b), supply5],
    setup: `Set A to ${a} and B to ${b} (a closed switch is a 0).`,
  }),
);

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push a 7400 (U1, four NAND gates) into the breadboard at f1 and a 7402 (U2, four NOR gates) at f10, and the switches at a20 and a26.',
    why: 'NAND and NOR are called universal: every other gate can be made of one of them alone.',
    done: {
      kind: 'all',
      checks: SEATS.map((s) => ({ kind: 'partPlaced', ref: s.ref, on: 'board' }) as const),
    },
  },
  joinStep(
    'supply',
    'Set the supply to 5 V and join it to pin 14 and pin 7 of both ICs, to the switches and to the ground of the analyzer.',
    'Each package has its own supply pins.',
    wired,
    [0, 1],
    [supply5],
  ),
  joinStep(
    'not',
    'NOT from a NAND: join input A to pins 1 and 2 of U1. NOT from a NOR: join A to pins 2 and 3 of U2. Take the two outputs, pin 3 of U1 and pin 1 of U2, to inputs 0 and 2 of the analyzer.',
    'A NAND with its inputs tied together is 1 when the input is 0 and 0 when it is 1: it is a NOT. So is a NOR with its inputs tied.',
    wired,
    [2, 9, 11],
  ),
  joinStep(
    'and',
    'AND from NAND gates: Join A to pin 4 of U1 and B to pin 5, so pin 6 is the NAND of A and B. Join pin 6 to pins 9 and 10, the inputs of a second NAND used as a NOT, and take its output, pin 8, to input 1 of the analyzer.',
    'A NAND followed by a NOT is an AND: the two inversions cancel.',
    wired,
    [3, 4, 7, 10],
  ),
  joinStep(
    'or',
    'OR from NOR gates: Join A to pin 5 of U2 and B to pin 6 (B is on the strip of pin 5 of U1), so pin 4 is the NOR of A and B. Join pin 4 to pins 8 and 9, and take the output, pin 10, to input 3 of the analyzer.',
    'A NOR followed by a NOT is an OR.',
    wired,
    [5, 6, 8, 12],
  ),
  {
    id: 'table',
    text: 'For each of the four settings of A and B record the word of the four outputs: NOT A from NAND is bit 0, AND bit 1, NOT A from NOR bit 2, OR bit 3.',
    why: 'The four columns must be the tables of NOT, AND, NOT and OR, though no AND, OR or NOT gate is in the circuit.',
    done: recordedAll(ROWS.map(([a, b]) => `w${a}${b}`)),
  },
];

const solution: SolutionStep[] = [
  ...SEATS.map((s) => ({ do: 'seat', ref: s.ref, at: s.at }) as const),
  ...supplySteps(),
  ...leadsOf(wired, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]),
  ...ROWS.flatMap(([a, b]) => [
    inputStep('SW1', a),
    inputStep('SW2', b),
    { do: 'record', task: `w${a}${b}` } as const,
  ]),
];

export const universalGates: Experiment = {
  slug: 'universal-gates',
  title: 'NAND and NOR as universal gates',
  group: 'digital',
  level: 2,
  minutes: 40,
  objective:
    'Build a NOT and an AND from NAND gates only, and a NOT and an OR from NOR gates only, and read their truth tables with a logic analyzer.',
  theory: [
    {
      kind: 'p',
      text: 'With a NAND gate alone every function can be made. Tied together, its two inputs make a NOT: Y = (A·A)’ = A’. A NAND followed by a NOT is an AND. With a NOR gate alone it is the same: tied inputs give a NOT, and a NOR followed by a NOT is an OR. Because they can make everything, NAND and NOR are the gates that chips are built from.',
    },
    {
      kind: 'math',
      latex:
        '\\overline{A\\cdot A} = \\overline{A}, \\quad \\overline{\\overline{A\\cdot B}} = A\\cdot B, \\quad \\overline{A+A} = \\overline{A}, \\quad \\overline{\\overline{A+B}} = A+B',
    },
  ],
  requires: {
    parts: ['7400 quad NAND', '7402 quad NOR', '2 × Switch'],
    instruments: ['DC power supply', 'Logic analyzer'],
  },
  diagram: levelDiagram('universal-gates', 'The output of one gate as a circuit'),
  reference: 'topology',
  compare: false,
  bench: {},
  start: [
    { do: 'instrument', type: 'psu', ref: PSU },
    { do: 'instrument', type: 'la', ref: LA },
    { do: 'part', type: 'ic-dip14', ref: 'U1', x: -330, y: 130, set: { device: '7400' } },
    { do: 'part', type: 'ic-dip14', ref: 'U2', x: -280, y: 130, set: { device: '7402' } },
    { do: 'part', type: 'switch', ref: 'SW1', x: -230, y: 130 },
    { do: 'part', type: 'switch', ref: 'SW2', x: -180, y: 130 },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'Gates made of NAND and of NOR',
      columns: [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
        { id: 'bits', label: 'NOT, AND (NAND); NOT, OR (NOR)' },
        { id: 'word', label: 'Word read' },
        { id: 'expected', label: 'Word expected' },
      ],
      rows: ROWS.map(([a, b]) => ({
        label: `A = ${a}, B = ${b}`,
        cells: {
          a: { kind: 'text', text: String(a) },
          b: { kind: 'text', text: String(b) },
          bits: { kind: 'text', text: [1 - a, a & b, 1 - a, a | b].join(' ') },
          word: { kind: 'task', task: `w${a}${b}` },
          expected: { kind: 'expected', task: `w${a}${b}` },
        },
      })),
    },
  ],
  expectedObservations: [
    'The first and third outputs are always the opposite of A: they are NOT gates, one made of a NAND and one of a NOR.',
    'The second output is 1 only when A and B are 1: an AND made of two NAND gates.',
    'The fourth output is 0 only when A and B are 0: an OR made of two NOR gates.',
  ],
  equations: [
    { label: 'NOT from NAND', latex: 'Y = \\overline{A\\cdot A} = \\overline{A}' },
    { label: 'AND from NAND', latex: 'Y = \\overline{\\overline{A\\cdot B}}' },
    { label: 'OR from NOR', latex: 'Y = \\overline{\\overline{A+B}}' },
  ],
  analysis: [
    {
      kind: 'p',
      text: 'Compare each word with the table in the observation table: the four columns match the tables of NOT, AND, NOT and OR on every row. The gates used are four NANDs and four NORs: how many does each of the functions cost? NOT one, AND two, OR two.',
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'How many NAND gates make an OR?',
      answer:
        'Three: A and B are each inverted by a NAND with its inputs tied, and the two inverted signals are the inputs of a third NAND (De Morgan: A + B = (A’·B’)’).',
    },
    {
      id: 'q2',
      text: 'Why is a NAND with one input left open not a NOT?',
      answer:
        'An open TTL input reads high, so the NAND of A and 1 is the NOT of A. It is a NOT, but an open input picks up noise: tying it high or to the other input is better.',
    },
    {
      id: 'q3',
      text: 'Which is faster, an AND of one gate or one made of two NAND gates?',
      answer:
        'The single gate has one delay in the path (8 ns for a 74LS08). The two NAND gates have two (9 ns and 10 ns), so the AND of two NANDs is about twice as slow.',
    },
  ],
  solution,
};

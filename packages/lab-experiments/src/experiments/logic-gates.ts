import type { Experiment, SolutionStep, Step, Task } from '../types.ts';
import {
  LA,
  PSU,
  analyzerTimeBase,
  inputCheck,
  inputStep,
  joinStep,
  leadsOf,
  levelDiagram,
  recordedAll,
  supply5,
  supplySteps,
  timingTask,
  wire,
  wordTask,
} from './digKit.ts';
import type { PartSeat } from './digKit.ts';

/** AND, OR, XOR, XNOR and NOT on the same two inputs: A from a clock source held at a level, B from a switch. */
const SEATS: PartSeat[] = [
  { ref: 'U1', type: 'ic', at: 'f1' },
  { ref: 'U2', type: 'ic', at: 'f10' },
  { ref: 'U3', type: 'ic', at: 'f19' },
  { ref: 'U4', type: 'ic', at: 'f28' },
  { ref: 'U5', type: 'ic', at: 'f37' },
  { ref: 'CK1', type: 'clock', at: 'a46' },
  { ref: 'SW1', type: 'switch', at: 'a52' },
];

const NETS = [
  // 0 the supply, and 1 the common
  ['PSU1.POS', '+', 'U1.14', 'U2.14', 'U3.14', 'U4.14', 'U5.14'],
  ['PSU1.NEG', '-', 'U1.7', 'U2.7', 'U3.7', 'U4.7', 'U5.7', 'CK1.GND', 'SW1.2', 'LA1.GND'],
  // 2 input A, and 3 input B
  ['CK1.OUT', 'U1.1', 'U2.1', 'U3.1', 'U4.1', 'U5.1'],
  ['SW1.1', 'U1.2', 'U2.2', 'U3.2', 'U4.2'],
  // 4 to 8 the outputs to the analyzer
  ['U1.3', 'LA1.CH0'],
  ['U2.3', 'LA1.CH1'],
  ['U3.3', 'LA1.CH2'],
  ['U4.3', 'LA1.CH3'],
  ['U5.2', 'LA1.CH4'],
  // 9 the input A to the analyzer, for the delay
  ['U1.1', 'LA1.CH5'],
] as const;

const wired = wire(SEATS, NETS);

/** A is the clock source's manual level; B is a switch to ground. */
const aIs = (v: 0 | 1) =>
  ({
    kind: 'partValue',
    ref: 'CK1',
    key: 'level',
    within: v === 1 ? ([1, 1] as const) : ([0, 0] as const),
  }) as const;

const ROWS = [
  [0, 0],
  [0, 1],
  [1, 0],
  [1, 1],
] as const;

const OUTPUTS = [
  { channel: 0, at: 'U1.3' },
  { channel: 1, at: 'U2.3' },
  { channel: 2, at: 'U3.3' },
  { channel: 3, at: 'U4.3' },
  { channel: 4, at: 'U5.2' },
] as const;

/** The truth table of the row as the table of a text book gives it, for the page's table: AND OR XOR XNOR NOT. */
const rowText = (a: number, b: number): string =>
  [a & b, a | b, a ^ b, 1 - (a ^ b), 1 - a].join(' ');

const tasks: Task[] = [
  ...ROWS.map(([a, b]) =>
    wordTask({
      id: `w${a}${b}`,
      label: `The outputs of the five gates with A = ${a} and B = ${b}, as one number`,
      channels: OUTPUTS,
      ground: 'PSU1.NEG',
      expected: `gates(${a},${b},'AND','OR','XOR','XNOR','NOT')`,
      requires: [aIs(a), inputCheck('SW1', b), supply5],
      setup: `Set A to ${a} (the clock source's level) and B to ${b} (a closed switch is a 0).`,
    }),
  ),
  timingTask({
    id: 'frequency',
    label: 'Frequency at the output of the AND gate with B = 1 and A a clock of 1 MHz',
    channel: 0,
    at: 'U1.3',
    ground: 'PSU1.NEG',
    quantity: 'frequency',
    expected: "half(part('CK1','frequency'),1)",
    tolerance: { relative: 0.01 },
    requires: [
      analyzerTimeBase(1e-6),
      inputCheck('SW1', 1),
      { kind: 'partValue', ref: 'CK1', key: 'frequency', within: [0.99e6, 1.01e6] },
      supply5,
    ],
    setup:
      'Set B to 1, the clock source to 1 MHz, and the analyzer to timing mode at 1 µs a division.',
  }),
  timingTask({
    id: 'tpd-rise',
    label: 'Time from a rise of A to the rise of the AND output (propagation delay)',
    channel: 0,
    at: 'U1.3',
    ground: 'PSU1.NEG',
    quantity: 'riseDelay',
    from: { channel: 5, at: 'U1.1' },
    expected: "tpd('7408','lh')",
    tolerance: { absolute: 2e-9 },
    requires: [
      analyzerTimeBase(2e-7),
      inputCheck('SW1', 1),
      { kind: 'partValue', ref: 'CK1', key: 'frequency', within: [0.99e6, 1.01e6] },
      supply5,
    ],
    setup: 'Set the analyzer to 200 ns a division, with the clock at 1 MHz and B at 1.',
  }),
  timingTask({
    id: 'tpd-fall',
    label: 'Time from a fall of A to the fall of the AND output',
    channel: 0,
    at: 'U1.3',
    ground: 'PSU1.NEG',
    quantity: 'fallDelay',
    from: { channel: 5, at: 'U1.1' },
    expected: "tpd('7408','hl')",
    tolerance: { absolute: 2e-9 },
    requires: [
      analyzerTimeBase(2e-7),
      inputCheck('SW1', 1),
      { kind: 'partValue', ref: 'CK1', key: 'frequency', within: [0.99e6, 1.01e6] },
      supply5,
    ],
    setup: 'The same settings: read the fall as well as the rise.',
  }),
];

const WORD_IDS = ROWS.map(([a, b]) => `w${a}${b}`);

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push the five ICs into the breadboard at f1, f10, f19, f28 and f37, the clock source at a46 and the switch at a52.',
    why: 'U1 is a 7408 (four AND gates), U2 a 7432 (OR), U3 a 7486 (XOR), U4 a 74266 (XNOR) and U5 a 7404 (six inverters). Only the first gate of each is used.',
    done: {
      kind: 'all',
      checks: SEATS.map((s) => ({ kind: 'partPlaced', ref: s.ref, on: 'board' }) as const),
    },
  },
  joinStep(
    'supply',
    'Set the supply to 5 V. Join its plus to pin 14 of each IC and its minus to pin 7, to the ground of the clock source, the switch and the analyzer, and switch it on.',
    'The family works from 5 V: below 4.5 V or above 5.5 V the outputs are not what the table says. An IC with no supply drives nothing.',
    wired,
    [0, 1],
    [supply5],
  ),
  joinStep(
    'inputs',
    'Join the output of the clock source to pin 1 of the five ICs: this is input A. Join the switch to pin 2 of the first four: input B. Set the clock source to a low output and open the switch.',
    'Every gate sees the same two bits, so the five tables are read together. The NOT gate has one input, A. An open switch leaves an input at 1, as a 74LS input left alone reads high.',
    wired,
    [2, 3],
  ),
  joinStep(
    'outputs',
    'Join the outputs to the analyzer: pin 3 of U1 to input 0, pin 3 of U2 to input 1, pin 3 of U3 to input 2, pin 3 of U4 to input 3, pin 2 of U5 to input 4, and input A (pin 1 of U1) to input 5.',
    'The analyzer reads the five outputs at once as the bits of one number, input 0 the least significant: AND, OR, XOR, XNOR, NOT A.',
    wired,
    [4, 5, 6, 7, 8, 9],
  ),
  {
    id: 'table',
    text: 'For each of the four settings of A and B, record the word of the five outputs.',
    why: 'Each word is the truth-table row: with A = 1 and B = 1 AND is 1, OR 1, XOR 0, XNOR 1, NOT 0, which is 01011 in binary with AND as the last bit, the number 11.',
    done: recordedAll(WORD_IDS),
  },
  {
    id: 'timing',
    text: 'Set B to 1 and the clock source to 1 MHz, and put the analyzer in timing mode. At 1 µs a division read the frequency of the AND output. At 200 ns a division read the time from a rise of A to the rise of the output, and from a fall to the fall.',
    why: 'A gate is not instantaneous. The output follows the input after the propagation delay, 8 ns going high and 10 ns going low for a 74LS08, and a real input that changes faster than that is not seen.',
    done: recordedAll(['frequency', 'tpd-rise', 'tpd-fall']),
  },
];

const solution: SolutionStep[] = [
  ...SEATS.map((s) => ({ do: 'seat', ref: s.ref, at: s.at }) as const),
  ...supplySteps(),
  ...leadsOf(wired, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]),
  ...ROWS.flatMap(([a, b]) => [
    { do: 'set', ref: 'CK1', key: 'level', value: a === 1 } as const,
    inputStep('SW1', b as 0 | 1),
    { do: 'record', task: `w${a}${b}` } as const,
  ]),
  inputStep('SW1', 1),
  { do: 'set', ref: 'CK1', key: 'frequency', value: 1e6 },
  { do: 'set', ref: LA, key: 'timeDiv', value: 1e-6 },
  { do: 'record', task: 'frequency' },
  { do: 'set', ref: LA, key: 'timeDiv', value: 2e-7 },
  { do: 'record', task: 'tpd-rise' },
  { do: 'record', task: 'tpd-fall' },
];

export const logicGates: Experiment = {
  slug: 'logic-gates',
  title: 'Logic gates: truth tables and propagation delay',
  group: 'digital',
  level: 2,
  minutes: 45,
  objective:
    'Read the truth tables of an AND, an OR, an XOR, an XNOR and a NOT gate on the same inputs with a logic analyzer, and measure the frequency and the propagation delay of a gate with a clock. Compare each word with the table.',
  theory: [
    {
      kind: 'p',
      text: 'A gate gives a 1 or a 0 at its output for each pair of levels at its inputs: AND is 1 when both inputs are 1, OR when either is, XOR when they differ, and XNOR when they are the same. NOT turns a level over. The tables are the definition: nothing is calculated.',
    },
    {
      kind: 'math',
      latex:
        'Y_{AND} = A \\cdot B,\\ Y_{OR} = A + B,\\ Y_{XOR} = A \\oplus B,\\ Y_{XNOR} = \\overline{A \\oplus B},\\ Y_{NOT} = \\overline{A}',
    },
    {
      kind: 'p',
      text: 'A real gate has a delay. When an input changes the output follows after the propagation delay t_PLH going high and t_PHL going low; for the 74LS08 the data sheet gives 8 ns and 10 ns typically. The analyzer here shows the logic in time, with the delays of the parts, so the delay can be read.',
    },
  ],
  requires: {
    parts: [
      '7408 quad AND',
      '7432 quad OR',
      '7486 quad XOR',
      '74266 quad XNOR',
      '7404 hex inverter',
      'Clock source',
      'Switch',
    ],
    instruments: ['DC power supply', 'Logic analyzer'],
  },
  diagram: levelDiagram('logic-gates', 'The output of one gate as a circuit'),
  reference: 'topology',
  compare: false,
  bench: {},
  start: [
    { do: 'instrument', type: 'psu', ref: PSU },
    { do: 'instrument', type: 'la', ref: LA },
    { do: 'part', type: 'ic-dip14', ref: 'U1', x: -330, y: 130, set: { device: '7408' } },
    { do: 'part', type: 'ic-dip14', ref: 'U2', x: -280, y: 130, set: { device: '7432' } },
    { do: 'part', type: 'ic-dip14', ref: 'U3', x: -230, y: 130, set: { device: '7486' } },
    { do: 'part', type: 'ic-dip14', ref: 'U4', x: -180, y: 130, set: { device: '74266' } },
    { do: 'part', type: 'ic-dip14', ref: 'U5', x: -130, y: 130, set: { device: '7404' } },
    { do: 'part', type: 'clock-source', ref: 'CK1', x: -330, y: 230 },
    { do: 'part', type: 'switch', ref: 'SW1', x: -280, y: 230 },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'Truth tables of the five gates',
      columns: [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
        { id: 'table', label: 'AND OR XOR XNOR NOT' },
        { id: 'word', label: 'Word read' },
        { id: 'expected', label: 'Word expected' },
      ],
      rows: ROWS.map(([a, b]) => ({
        label: `A = ${a}, B = ${b}`,
        cells: {
          a: { kind: 'text', text: String(a) },
          b: { kind: 'text', text: String(b) },
          table: { kind: 'text', text: rowText(a, b) },
          word: { kind: 'task', task: `w${a}${b}` },
          expected: { kind: 'expected', task: `w${a}${b}` },
        },
      })),
    },
    {
      title: 'Timing of the AND gate',
      columns: [
        { id: 'f', label: 'Frequency', unit: 'Hz' },
        { id: 'r', label: 'Rise delay', unit: 's' },
        { id: 'fd', label: 'Fall delay', unit: 's' },
      ],
      rows: [
        {
          label: 'Measured',
          cells: {
            f: { kind: 'task', task: 'frequency' },
            r: { kind: 'task', task: 'tpd-rise' },
            fd: { kind: 'task', task: 'tpd-fall' },
          },
        },
        {
          label: 'Data sheet',
          cells: {
            f: { kind: 'expected', task: 'frequency' },
            r: { kind: 'expected', task: 'tpd-rise' },
            fd: { kind: 'expected', task: 'tpd-fall' },
          },
        },
      ],
    },
  ],
  expectedObservations: [
    'With A = 1 and B = 1 the word is 11: AND, OR and XNOR are 1 and XOR and NOT are 0.',
    'With A = 0 and B = 0 the word is 24: only XNOR and NOT are 1.',
    'The AND output has the frequency of the clock, and follows its rise 8 ns later and its fall 10 ns later.',
  ],
  equations: [
    { label: 'AND', latex: 'Y = A \\cdot B' },
    { label: 'OR', latex: 'Y = A + B' },
    { label: 'XOR', latex: 'Y = A \\oplus B' },
    { label: 'XNOR', latex: 'Y = \\overline{A \\oplus B}' },
  ],
  analysis: [
    {
      kind: 'p',
      text: 'The word is read with input 0 as the least significant bit, so AND is bit 0 and NOT bit 4. Write each word in binary and read the five bits against the table: they agree row by row. Change nothing in the circuit but the inputs and the tables stay the same: that is what makes them tables.',
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'Which gate is 1 only when its two inputs are the same?',
      answer: 'The XNOR. It is the XOR with its output turned over.',
    },
    {
      id: 'q2',
      text: 'The clock is 100 MHz. Can the 74LS08 follow it?',
      answer:
        'No. The period is 10 ns, as long as the propagation delay of the gate (8 to 10 ns), so the output would barely move. A 74LS gate follows a clock of a few megahertz.',
    },
    {
      id: 'q3',
      text: 'What does a gate output do when one input is not at a level, between 0.8 V and 2 V?',
      answer:
        'It may give an unknown level: the part is only defined for inputs that are clearly low or high.',
    },
  ],
  solution,
};

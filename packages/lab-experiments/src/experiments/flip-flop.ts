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

/** A 7476 JK flip-flop on its falling edge: J and K from switches, the clock a clock source stepped by hand and then run, preset and clear. */
const SEATS: PartSeat[] = [
  { ref: 'U1', type: 'ic', at: 'f1', pins: 16 },
  { ref: 'SW1', type: 'switch', at: 'a20' },
  { ref: 'SW2', type: 'switch', at: 'a26' },
  { ref: 'SW3', type: 'switch', at: 'a40' },
  { ref: 'SW4', type: 'switch', at: 'a46' },
  { ref: 'CK1', type: 'clock', at: 'a52' },
];

const NETS = [
  ['PSU1.POS', '+', 'U1.5'],
  ['PSU1.NEG', '-', 'U1.13', 'CK1.GND', 'SW1.2', 'SW2.2', 'SW3.2', 'SW4.2', 'LA1.GND'],
  // 2 the clock (pin 1), and to the analyzer (input 2); 3 J (pin 4); 4 K (pin 16); 5 preset (pin 2); 6 clear (pin 3)
  ['CK1.OUT', 'U1.1', 'LA1.CH2'],
  ['SW1.1', 'U1.4'],
  ['SW2.1', 'U1.16'],
  ['SW3.1', 'U1.2'],
  ['SW4.1', 'U1.3'],
  // 7 Q (pin 15) and 8 Q-bar (pin 14) to the analyzer
  ['U1.15', 'LA1.CH0'],
  ['U1.14', 'LA1.CH1'],
] as const;

const wired = wire(SEATS, NETS);

const OUT = [
  { channel: 0, at: 'U1.15' },
  { channel: 1, at: 'U1.14' },
] as const;

/** The sequence of the table: Q before, J, K. Each row follows the one before, so that Q before is what the row before left. */
const ROWS = [
  { id: 'set', q: 0, j: 1, k: 0, name: 'set' },
  { id: 'hold', q: 1, j: 0, k: 0, name: 'hold' },
  { id: 'reset', q: 1, j: 0, k: 1, name: 'reset' },
  { id: 'toggle0', q: 0, j: 1, k: 1, name: 'toggle from 0' },
  { id: 'toggle1', q: 1, j: 1, k: 1, name: 'toggle from 1' },
] as const;

const lowIs = (ref: string, high: boolean) => inputCheck(ref, high ? 1 : 0);
const clockLow = { kind: 'partValue', ref: 'CK1', key: 'level', within: [0, 0] } as const;

const tasks: Task[] = [
  wordTask({
    id: 'preset',
    label: 'Q and Q-bar as one number with PRE held low, with no clock',
    channels: OUT,
    ground: 'PSU1.NEG',
    expected: 'jkWord(1,0,1)',
    requires: [lowIs('SW3', false), lowIs('SW4', true), clockLow, supply5],
    setup: 'Close SW3 (PRE low) with CLR open. The clock source is low and does not move.',
  }),
  wordTask({
    id: 'clear',
    label: 'Q and Q-bar as one number with CLR held low, with no clock',
    channels: OUT,
    ground: 'PSU1.NEG',
    expected: 'jkWord(0,1,0)',
    requires: [lowIs('SW3', true), lowIs('SW4', false), clockLow, supply5],
    setup: 'Open SW3 and close SW4 (CLR low).',
  }),
  ...ROWS.map((r) =>
    wordTask({
      id: r.id,
      label: `Q and Q-bar after a clock pulse with J = ${r.j} and K = ${r.k}, Q having been ${r.q} (${r.name})`,
      channels: OUT,
      ground: 'PSU1.NEG',
      expected: `jkWord(${r.j},${r.k},${r.q})`,
      requires: [
        inputCheck('SW1', r.j as 0 | 1),
        inputCheck('SW2', r.k as 0 | 1),
        lowIs('SW3', true),
        lowIs('SW4', true),
        clockLow,
        supply5,
      ],
      setup: `Set J = ${r.j} and K = ${r.k}, give one pulse of the clock (the level high and then low: the flip-flop acts as it falls), and read.`,
    }),
  ),
  timingTask({
    id: 'divide',
    label: 'Frequency of Q with J = K = 1 and a clock of 1 kHz',
    channel: 0,
    at: 'U1.15',
    ground: 'PSU1.NEG',
    quantity: 'frequency',
    expected: "half(part('CK1','frequency'),2)",
    tolerance: { relative: 0.01 },
    requires: [
      analyzerTimeBase(1e-3),
      inputCheck('SW1', 1),
      inputCheck('SW2', 1),
      { kind: 'partValue', ref: 'CK1', key: 'frequency', within: [990, 1010] },
      supply5,
    ],
    setup:
      'Set J and K to 1, the clock source to 1 kHz and the analyzer to timing mode at 1 ms a division.',
  }),
  timingTask({
    id: 'tcq',
    label: 'Time from a fall of the clock to the rise of Q (clock to output delay)',
    channel: 0,
    at: 'U1.15',
    ground: 'PSU1.NEG',
    quantity: 'fallRiseDelay',
    from: { channel: 2, at: 'U1.1' },
    expected: "tpd('7476','lh')",
    tolerance: { absolute: 2e-9 },
    requires: [
      analyzerTimeBase(2e-7),
      inputCheck('SW1', 1),
      inputCheck('SW2', 1),
      { kind: 'partValue', ref: 'CK1', key: 'frequency', within: [0.99e6, 1.01e6] },
      supply5,
    ],
    setup:
      'Set the clock source to 1 MHz and the analyzer to 200 ns a division, with Q cleared first.',
  }),
];

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push the 7476 (U1, two JK flip-flops) into the breadboard at f1, the switches at a20, a26, a40 and a46, and the clock source at a52.',
    why: 'A flip-flop remembers one bit. The 7476 changes its output on the falling edge of its clock, as the data sheet says, from J and K as they were just before.',
    done: {
      kind: 'all',
      checks: SEATS.map((s) => ({ kind: 'partPlaced', ref: s.ref, on: 'board' }) as const),
    },
  },
  joinStep(
    'supply',
    'Set the supply to 5 V. Join its plus to pin 5 and its minus to pin 13 (this package has them there), to the clock source, the switches and the analyzer.',
    'The supply pins of the 7476 are 5 and 13, not 16 and 8 as in most 16-pin parts.',
    wired,
    [0, 1],
    [supply5],
  ),
  joinStep(
    'inputs',
    'Join the clock source to the clock of the first flip-flop (pin 1) and to input 2 of the analyzer. Join SW1 to J (pin 4), SW2 to K (pin 16), SW3 to the preset (pin 2) and SW4 to the clear (pin 3).',
    'Preset and clear are active low and act at once, without a clock. J and K say what the next clock edge does.',
    wired,
    [2, 3, 4, 5, 6],
  ),
  joinStep(
    'outputs',
    'Take Q (pin 15) to input 0 of the analyzer and Q-bar (pin 14) to input 1.',
    'Q and Q-bar are always opposite, except when preset and clear are both low.',
    wired,
    [7, 8],
  ),
  {
    id: 'async',
    text: 'Close SW3 (preset low) and record the outputs. Open it, close SW4 (clear low), and record again. Then open SW4.',
    why: 'Preset forces Q to 1 and clear forces it to 0, whatever the clock and J and K are doing.',
    done: recordedAll(['preset', 'clear']),
  },
  {
    id: 'table',
    text: 'With the flip-flop cleared, give it one pulse of the clock (the clock source’s level high and then low) for each row of the table, and record the outputs: set, hold, reset, toggle from 0 and toggle from 1.',
    why: 'J = 1, K = 0 sets Q; J = K = 0 holds it; J = 0, K = 1 resets it; J = K = 1 toggles it. The state is kept between the pulses: each row begins from the Q the row before left.',
    done: recordedAll(ROWS.map((r) => r.id)),
  },
  {
    id: 'timing',
    text: 'Set J and K to 1 and the clock source to 1 kHz, and in timing mode at 1 ms a division read the frequency of Q. Then clear the flip-flop, set the clock source to 1 MHz and 200 ns a division, and read the time from a fall of the clock to the rise of Q.',
    why: 'With J = K = 1 every clock fall toggles Q, so Q runs at half the clock frequency. And Q does not change at the instant of the edge but after the clock-to-output delay, 16 ns going high for a 74LS76.',
    done: recordedAll(['divide', 'tcq']),
  },
];

const solution: SolutionStep[] = [
  ...SEATS.map((s) => ({ do: 'seat', ref: s.ref, at: s.at }) as const),
  ...supplySteps(),
  ...leadsOf(wired, [0, 1, 2, 3, 4, 5, 6, 7, 8]),
  // Preset and clear are low when closed. Open: 1.
  inputStep('SW3', 0),
  { do: 'record', task: 'preset' },
  inputStep('SW3', 1),
  inputStep('SW4', 0),
  { do: 'record', task: 'clear' },
  inputStep('SW4', 1),
  ...ROWS.flatMap((r) => [
    // The rows are in an order where Q is what the row before left (after the clear, Q is 0).
    inputStep('SW1', r.j as 0 | 1),
    inputStep('SW2', r.k as 0 | 1),
    { do: 'set', ref: 'CK1', key: 'level', value: true } as const,
    { do: 'set', ref: 'CK1', key: 'level', value: false } as const,
    { do: 'record', task: r.id } as const,
  ]),
  // Timing: J = K = 1 already. The flip-flop is cleared to start the 1 MHz run from 0.
  { do: 'set', ref: LA, key: 'timeDiv', value: 1e-3 },
  { do: 'record', task: 'divide' },
  inputStep('SW4', 0),
  inputStep('SW4', 1),
  { do: 'set', ref: 'CK1', key: 'frequency', value: 1e6 },
  { do: 'set', ref: LA, key: 'timeDiv', value: 2e-7 },
  { do: 'record', task: 'tcq' },
];

export const flipFlop: Experiment = {
  slug: 'flip-flop',
  title: 'The JK flip-flop: operation and timing',
  group: 'digital',
  level: 3,
  minutes: 55,
  objective:
    'Operate a 7476 JK flip-flop: set, hold, reset and toggle it with J and K and a clock edge, force it with preset and clear, divide a clock by two and read the delay from the clock edge to the output. Compare each reading with the function table.',
  theory: [
    {
      kind: 'p',
      text: 'A flip-flop stores one bit and changes it only at the clock edge. For the JK flip-flop, the output after the edge depends on J and K and on the output before: J = K = 0 holds it, J = 0 and K = 1 resets it to 0, J = 1 and K = 0 sets it to 1, and J = K = 1 toggles it. Preset and clear are asynchronous: they act at once.',
    },
    { kind: 'math', latex: 'Q^{+} = J\\,\\overline{Q} + \\overline{K}\\,Q' },
    {
      kind: 'p',
      text: 'The inputs must be steady for the set-up time before the edge and the hold time after it, 20 ns and 0 ns for the 74LS76: data that changes inside that window can leave the flip-flop in an unknown state, which the simulator shows as an unknown level. With J = K = 1 the output toggles at each falling edge: it is the clock divided by two.',
    },
  ],
  requires: {
    parts: ['7476 dual JK flip-flop', '4 × Switch', 'Clock source'],
    instruments: ['DC power supply', 'Logic analyzer'],
  },
  diagram: levelDiagram('flip-flop', 'The output of one gate as a circuit'),
  reference: 'topology',
  compare: false,
  bench: {},
  start: [
    { do: 'instrument', type: 'psu', ref: PSU },
    { do: 'instrument', type: 'la', ref: LA },
    { do: 'part', type: 'ic-dip16', ref: 'U1', x: -330, y: 130, set: { device: '7476' } },
    { do: 'part', type: 'switch', ref: 'SW1', x: -280, y: 130 },
    { do: 'part', type: 'switch', ref: 'SW2', x: -230, y: 130 },
    { do: 'part', type: 'switch', ref: 'SW3', x: -180, y: 130 },
    { do: 'part', type: 'switch', ref: 'SW4', x: -130, y: 130 },
    { do: 'part', type: 'clock-source', ref: 'CK1', x: -80, y: 130 },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'Operation of the JK flip-flop',
      columns: [
        { id: 'j', label: 'J' },
        { id: 'k', label: 'K' },
        { id: 'q', label: 'Q before' },
        { id: 'next', label: 'Q after' },
        { id: 'word', label: 'Word read (Q̅, Q)' },
        { id: 'expected', label: 'Word expected' },
      ],
      rows: [
        {
          label: 'Preset',
          cells: {
            j: { kind: 'text', text: 'X' },
            k: { kind: 'text', text: 'X' },
            q: { kind: 'text', text: 'X' },
            next: { kind: 'text', text: '1' },
            word: { kind: 'task', task: 'preset' },
            expected: { kind: 'expected', task: 'preset' },
          },
        },
        {
          label: 'Clear',
          cells: {
            j: { kind: 'text', text: 'X' },
            k: { kind: 'text', text: 'X' },
            q: { kind: 'text', text: 'X' },
            next: { kind: 'text', text: '0' },
            word: { kind: 'task', task: 'clear' },
            expected: { kind: 'expected', task: 'clear' },
          },
        },
        ...ROWS.map((r) => ({
          label: r.name.charAt(0).toUpperCase() + r.name.slice(1),
          cells: {
            j: { kind: 'text' as const, text: String(r.j) },
            k: { kind: 'text' as const, text: String(r.k) },
            q: { kind: 'text' as const, text: String(r.q) },
            next: {
              kind: 'text' as const,
              text: String(r.j === 0 && r.k === 0 ? r.q : r.j === 0 ? 0 : r.k === 0 ? 1 : 1 - r.q),
            },
            word: { kind: 'task' as const, task: r.id },
            expected: { kind: 'expected' as const, task: r.id },
          },
        })),
      ],
    },
    {
      title: 'Timing of the flip-flop',
      columns: [
        { id: 'f', label: 'Frequency of Q', unit: 'Hz' },
        { id: 'd', label: 'Clock to Q delay', unit: 's' },
      ],
      rows: [
        {
          label: 'Measured',
          cells: { f: { kind: 'task', task: 'divide' }, d: { kind: 'task', task: 'tcq' } },
        },
        {
          label: 'Expected',
          cells: { f: { kind: 'expected', task: 'divide' }, d: { kind: 'expected', task: 'tcq' } },
        },
      ],
    },
  ],
  expectedObservations: [
    'Preset gives Q = 1 and clear Q = 0 with no clock; the word is 1 for Q = 1 (Q-bar the high bit: Q-bar = 0) and 2 for Q = 0.',
    'The rows set, hold, reset, toggle from 0 and toggle from 1 give Q = 1, 1, 0, 1, 0.',
    'With J = K = 1 and a clock of 1 kHz, Q is 500 Hz. Q rises 16 ns after a fall of a clock of 1 MHz.',
  ],
  equations: [{ label: 'JK flip-flop', latex: 'Q^{+} = J\\overline{Q} + \\overline{K}Q' }],
  analysis: [
    {
      kind: 'p',
      text: 'The words are Q in bit 0 and Q-bar in bit 1: 1 means Q is 1 (and Q-bar 0), 2 means Q is 0. The sequence of five rows is also a test that the state is kept: the hold row reads 1 only because the set row left it at 1 and a clock pulse with J = K = 0 did not change it.',
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'What happens to Q when J = K = 1 and the clock runs at 1 MHz?',
      answer:
        'It toggles at every falling edge, so it is a square wave of 500 kHz: the flip-flop divides by two.',
    },
    {
      id: 'q2',
      text: 'How is a D flip-flop made of a JK flip-flop?',
      answer:
        'Join K to the inverse of J and use J as D: Q takes the value of D at the clock edge.',
    },
    {
      id: 'q3',
      text: 'What happens if J changes 5 ns before the falling edge?',
      answer:
        'The set-up time of 20 ns is not met. The flip-flop may take either value or be unknown: the simulator makes the output unknown and reports a set-up violation.',
    },
  ],
  solution,
};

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

/** A 74164 eight-bit shift register: the data from a switch, the clock a clock source stepped by hand, the outputs on the analyzer. */
const SEATS: PartSeat[] = [
  { ref: 'U1', type: 'ic', at: 'f1' },
  { ref: 'SW1', type: 'switch', at: 'a20' },
  { ref: 'SW2', type: 'switch', at: 'a26' },
  { ref: 'CK1', type: 'clock', at: 'a32' },
];

const OUTPUT_PINS = [3, 4, 5, 6, 10, 11, 12, 13] as const;

const NETS = [
  ['PSU1.POS', '+', 'U1.14'],
  ['PSU1.NEG', '-', 'U1.7', 'CK1.GND', 'SW1.2', 'SW2.2', 'LA1.GND'],
  // 2 the data to both serial inputs (pins 1 and 2), 3 the clock (pin 8), 4 the clear (pin 9)
  ['SW1.1', 'U1.1', 'U1.2'],
  ['CK1.OUT', 'U1.8'],
  ['SW2.1', 'U1.9'],
  // 5 to 12 the eight outputs QA to QH to the eight inputs of the analyzer
  ...OUTPUT_PINS.map((p, i) => [`U1.${p}`, `LA1.CH${i}`]),
] as const;

const wired = wire(SEATS, NETS);
const CHANNELS = OUTPUT_PINS.map((p, i) => ({ channel: i, at: `U1.${p}` }));

/** The bits that are shifted in, in the order of the clocks. */
const DATA = '1011';

const tasks: Task[] = [
  ...[1, 2, 4].map((n) =>
    wordTask({
      id: `in${n}`,
      label: `The eight outputs, as one number, after ${n} clock pulse${n === 1 ? '' : 's'} of the data 1, 0, 1, 1`,
      channels: CHANNELS,
      ground: 'PSU1.NEG',
      expected: `shift('${DATA}',${n},8)`,
      requires: [inputCheck('SW2', 1), supply5],
      setup: `Shift in the first ${n} bit${n === 1 ? '' : 's'} of 1011, one pulse of the clock for each (the level high and then low).`,
    }),
  ),
  wordTask({
    id: 'out8',
    label:
      'The eight outputs after four more pulses with the data 0: the word has moved four places',
    channels: CHANNELS,
    ground: 'PSU1.NEG',
    expected: `shift('${DATA}',8,8)`,
    requires: [inputCheck('SW1', 0), inputCheck('SW2', 1), supply5],
    setup: 'Close SW1 (data 0) and give four more pulses.',
  }),
  wordTask({
    id: 'clear',
    label: 'The eight outputs with the clear held low',
    channels: CHANNELS,
    ground: 'PSU1.NEG',
    expected: "shift('',0,8)",
    requires: [inputCheck('SW2', 0), supply5],
    setup: 'Close SW2: the clear is low and acts at once.',
  }),
];

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push the 74164 (U1) into the breadboard at f1, the switches at a20 and a26 and the clock source at a32.',
    why: 'A shift register is a row of flip-flops, each taking its data from the one before. The 74164 has eight, with the data going in at one end.',
    done: {
      kind: 'all',
      checks: SEATS.map((s) => ({ kind: 'partPlaced', ref: s.ref, on: 'board' }) as const),
    },
  },
  joinStep(
    'supply',
    'Set the supply to 5 V and join its plus to pin 14 and its minus to pin 7, to the clock source, the switches and the analyzer ground.',
    'Each package has its own supply pins.',
    wired,
    [0, 1],
    [supply5],
  ),
  joinStep(
    'inputs',
    'Join SW1, the data, to both serial inputs, pins 1 and 2. Join the clock source to the clock, pin 8, and SW2 to the clear, pin 9. Leave SW2 open.',
    'The two serial inputs are ANDed: joined together they are one input. The clear is active low and empties the register at once.',
    wired,
    [2, 3, 4],
  ),
  joinStep(
    'outputs',
    'Take the outputs QA to QH, pins 3, 4, 5, 6, 10, 11, 12 and 13, to the inputs 0 to 7 of the analyzer.',
    'The eight outputs are read as one number with QA, the first stage, as the least significant bit.',
    wired,
    [5, 6, 7, 8, 9, 10, 11, 12],
  ),
  {
    id: 'shift',
    text: 'Shift in the data 1, 0, 1, 1: set the data and give one pulse of the clock (the clock source’s level high and then low) for each bit. Record the outputs after the first, the second... pulse as the table asks, and after four.',
    why: 'On the rising edge each stage takes what the one before held, and the first takes the data. After four pulses the first bit entered has reached QD and the last is in QA.',
    done: recordedAll(['in1', 'in2', 'in4']),
  },
  {
    id: 'out',
    text: 'Set the data to 0 and give four more pulses. Record the outputs. Then close SW2 and record them again.',
    why: 'The four bits move on to QE to QH and zeros follow them in. The clear empties the register without a clock.',
    done: recordedAll(['out8', 'clear']),
  },
];

const pulse = (): SolutionStep[] => [
  { do: 'set', ref: 'CK1', key: 'level', value: true },
  { do: 'set', ref: 'CK1', key: 'level', value: false },
];

const solution: SolutionStep[] = [
  ...SEATS.map((s) => ({ do: 'seat', ref: s.ref, at: s.at }) as const),
  ...supplySteps(),
  ...leadsOf(wired, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]),
  // The data 1, 0, 1, 1: an open switch is a 1.
  ...[...DATA].flatMap((bit, i) => {
    const out: SolutionStep[] = [];
    const before = i === 0 ? '1' : DATA[i - 1];
    if (bit !== before) out.push(inputStep('SW1', Number(bit) as 0 | 1));
    out.push(...pulse());
    if (i === 0) out.push({ do: 'record', task: 'in1' });
    if (i === 1) out.push({ do: 'record', task: 'in2' });
    if (i === 3) out.push({ do: 'record', task: 'in4' });
    return out;
  }),
  inputStep('SW1', 0),
  ...Array.from({ length: 4 }, pulse).flat(),
  { do: 'record', task: 'out8' },
  inputStep('SW2', 0),
  { do: 'record', task: 'clear' },
];

export const shiftRegister: Experiment = {
  slug: 'shift-register',
  title: 'An eight-bit shift register',
  group: 'digital',
  level: 3,
  minutes: 50,
  objective:
    'Shift the bits 1, 0, 1, 1 into a 74164 shift register with a clock, read its eight outputs as a number after one, two and four pulses and after four more, and clear it. Compare each word with the register that the pulses should have made.',
  theory: [
    {
      kind: 'p',
      text: 'A shift register is a row of D flip-flops with the output of each on the input of the next, all on one clock. At every rising edge each takes what the one before held, and the first takes the serial input. A word that is put in one bit at a time comes out of the parallel outputs after as many pulses as it has bits.',
    },
    {
      kind: 'math',
      latex: 'Q_A^{+} = D,\\quad Q_B^{+} = Q_A,\\ \\ldots,\\ Q_H^{+} = Q_G',
    },
    {
      kind: 'p',
      text: 'The register keeps its state between the clock edges, which the experiment shows by reading it after each: nothing moves except at an edge. With a feedback from the last stage to the first the same register is a ring counter.',
    },
  ],
  requires: {
    parts: ['74164 8-bit shift register', '2 × Switch', 'Clock source'],
    instruments: ['DC power supply', 'Logic analyzer'],
  },
  diagram: levelDiagram('shift-register', 'The output of one gate as a circuit'),
  reference: 'topology',
  compare: false,
  bench: {},
  start: [
    { do: 'instrument', type: 'psu', ref: PSU },
    { do: 'instrument', type: 'la', ref: LA },
    { do: 'part', type: 'ic-dip14', ref: 'U1', x: -330, y: 130, set: { device: '74164' } },
    { do: 'part', type: 'switch', ref: 'SW1', x: -280, y: 130 },
    { do: 'part', type: 'switch', ref: 'SW2', x: -230, y: 130 },
    { do: 'part', type: 'clock-source', ref: 'CK1', x: -180, y: 130 },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'The shift register after the pulses',
      columns: [
        { id: 'pulses', label: 'Pulses' },
        { id: 'bits', label: 'QH … QA' },
        { id: 'word', label: 'Word read' },
        { id: 'expected', label: 'Word expected' },
      ],
      rows: [
        ['in1', 1, '00000001'],
        ['in2', 2, '00000010'],
        ['in4', 4, '00001011'],
        ['out8', 8, '10110000'],
        ['clear', 0, '00000000'],
      ].map(([id, n, bits]) => ({
        label: id === 'clear' ? 'Clear' : `After ${n} pulses`,
        cells: {
          pulses: { kind: 'text' as const, text: String(n) },
          bits: { kind: 'text' as const, text: String(bits) },
          word: { kind: 'task' as const, task: String(id) },
          expected: { kind: 'expected' as const, task: String(id) },
        },
      })),
    },
  ],
  expectedObservations: [
    'After one pulse only QA is high: the word is 1. After two, the first bit has moved to QB and a 0 is in QA: the word is 2.',
    'After four pulses the register holds 1, 0, 1, 1 with the first bit at QD and the last in QA: QH … QA is 00001011, the number 11.',
    'After four more pulses the four bits are in QH … QE: 10110000, the number 176. The clear gives 0.',
  ],
  equations: [{ label: 'Shift', latex: 'Q_{k+1}^{+} = Q_k' }],
  analysis: [
    {
      kind: 'p',
      text: 'The word after n pulses is the data in reverse order: the last bit in is the least significant. Read the table’s bits column against the words: each is the binary form of its number. The bit that went in first is always the one furthest along the register.',
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'How many clock pulses fill an eight-bit register from the serial input?',
      answer: 'Eight: one for each bit.',
    },
    {
      id: 'q2',
      text: 'How is the register made into a ring counter?',
      answer:
        'Join the last output back to the serial input and start it with a single 1: the 1 goes round the register, once every eight pulses.',
    },
    {
      id: 'q3',
      text: 'Why must the data not change at the clock edge?',
      answer:
        'The first stage samples it then. A change inside the set-up and hold times (20 ns and 5 ns here) may give an unknown value, which then shifts along the register.',
    },
  ],
  solution,
};

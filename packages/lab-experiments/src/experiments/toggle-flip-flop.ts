import type { Check, Experiment, Step, Task } from '../types.ts';
import { SUPPLY_5V, level, outputDiagram, pinTask } from './digital.ts';

/** After this many pulses of the clock the flip-flop holds this: it changes on each one. */
const PULSES = [0, 1, 2, 3] as const;

const tasks: Task[] = PULSES.map((n) => {
  const high = n % 2 === 1;
  const requires: Check[] = [
    level('SW1', 1),
    { kind: 'partValue', ref: 'U1', key: 'state', within: [high ? 1 : 0, high ? 1 : 0] },
  ];
  return pinTask({
    id: `p${n}`,
    label: `Q after ${n} pulse${n === 1 ? '' : 's'} of the clock`,
    meter: 'DMM1',
    pin: 'U1.5',
    high,
    setup:
      n === 0
        ? 'Read Q before the first pulse.'
        : `Give the clock one more pulse: close SW1 and open it again. That makes ${n}.`,
    requires,
  });
});

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push the 7474 (U1) into the breadboard at f1, and the switch SW1 at a20.',
    why: 'The 7474 has two flip-flops. Only the first is used.',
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
    text: 'Set the supply to 5 V and connect it: plus to pin 14 of U1, minus to pin 7.',
    why: 'The flip-flop has to be powered to remember anything. When its supply goes, so does what it holds.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'PSU1.POS', b: 'U1.14' },
        { kind: 'joined', a: 'PSU1.NEG', b: 'U1.7' },
      ],
    },
  },
  {
    id: 'fixed',
    text: 'Join clear (pin 1) and preset (pin 4) to the supply plus, and join the data input D (pin 2) to the complement of the output, Q-bar (pin 6).',
    why: 'Clear and preset are active low: they force the output when they are 0. Held at 1 they do nothing. With D tied to Q-bar the next state is always the opposite of the present one.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'U1.1', b: 'PSU1.POS' },
        { kind: 'joined', a: 'U1.4', b: 'PSU1.POS' },
        { kind: 'joined', a: 'U1.2', b: 'U1.6' },
      ],
    },
  },
  {
    id: 'clock',
    text: 'Connect SW1 between the clock input, pin 3, and ground.',
    why: 'This 7474 takes its data on the rising edge of the clock. The switch is closed to take the clock low, and opened to let it rise: opening it is the edge.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'SW1.1', b: 'U1.3' },
        { kind: 'joined', a: 'SW1.2', b: 'PSU1.NEG' },
      ],
    },
  },
  {
    id: 'meter',
    text: 'Put DMM1 on DC volts between Q, pin 5, and ground, and switch the supply on.',
    why: 'The output is read as a voltage, and the voltage as a level.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'meterMode', instrument: 'DMM1', mode: 'vdc' },
        { kind: 'joined', a: 'DMM1.VΩ', b: 'U1.5' },
        { kind: 'joined', a: 'DMM1.COM', b: 'PSU1.NEG' },
        SUPPLY_5V,
      ],
    },
  },
  {
    id: 'read',
    text: 'Record Q, give the clock a pulse by closing SW1 and opening it again, and record Q again. Do this until you have the four readings.',
    why: 'Q changes on the rising edge only, so closing the switch changes nothing and opening it flips the output. Q goes through high and low at half the rate of the clock.',
    done: { kind: 'all', checks: tasks.map((t) => ({ kind: 'recorded', task: t.id }) as const) },
  },
];

export const toggleFlipFlop: Experiment = {
  slug: 'toggle-flip-flop',
  title: 'A flip-flop that toggles',
  group: 'digital',
  level: 2,
  minutes: 30,
  objective:
    'Wire a 7474 D flip-flop to toggle, give it pulses with a switch, and measure its output after each to see that it changes on the rising edge only and divides the clock by two.',
  theory: [
    {
      kind: 'p',
      text: 'A D flip-flop copies its D input to its output Q at the rising edge of its clock, and holds it until the next one. Between edges it does not matter what D does.',
    },
    { kind: 'math', latex: 'Q^{+} = D \\quad (\\text{at the rising edge})' },
    {
      kind: 'p',
      text: 'With D joined to the complement of Q, each edge copies the opposite of what is held. The output then changes at every rising edge of the clock, and so has half its frequency.',
    },
  ],
  requires: {
    parts: ['7474 dual D flip-flop', 'Switch'],
    instruments: ['DC power supply', 'Digital multimeter'],
  },
  diagram: outputDiagram('toggle-flip-flop', 'The output of the flip-flop'),
  bench: {},
  compare: false,
  start: [
    { do: 'instrument', type: 'psu', ref: 'PSU1' },
    { do: 'instrument', type: 'dmm', ref: 'DMM1' },
    { do: 'part', type: 'ic-dip14', ref: 'U1', x: -300, y: 130, set: { device: '7474' } },
    { do: 'part', type: 'switch', ref: 'SW1', x: -250, y: 130 },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'The output after each pulse',
      columns: [
        { id: 'v', label: 'Q', unit: 'V' },
        { id: 'e', label: 'Expected', unit: 'V' },
        { id: 'q', label: 'Level' },
      ],
      rows: PULSES.map((n) => ({
        label: `After ${n} pulse${n === 1 ? '' : 's'}`,
        cells: {
          v: { kind: 'task', task: `p${n}` },
          e: { kind: 'expected', task: `p${n}` },
          q: { kind: 'text', text: String(n % 2) },
        },
      })),
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'The clock is pulsed four times. How many times does Q go high?',
      answer:
        'Twice. Q goes high on every second rising edge, so its frequency is half that of the clock.',
    },
    {
      id: 'q2',
      text: 'Close the switch and read Q. Did it change? Why?',
      answer:
        'No. Closing the switch makes a falling edge of the clock, and this flip-flop takes its data on the rising edge only.',
    },
  ],
  solution: [
    { do: 'seat', ref: 'U1', at: 'f1' },
    { do: 'seat', ref: 'SW1', at: 'a20' },
    { do: 'set', ref: 'PSU1', key: 'voltage', value: 5 },
    { do: 'lead', from: 'PSU1.POS', to: 'T+1' },
    { do: 'lead', from: 'PSU1.NEG', to: 'T-1' },
    { do: 'lead', from: 'T+2', to: 'a1' },
    { do: 'lead', from: 'T-2', to: 'g7' },
    { do: 'lead', from: 'T+3', to: 'h1' },
    { do: 'lead', from: 'T+4', to: 'h4' },
    { do: 'lead', from: 'h2', to: 'h6' },
    { do: 'lead', from: 'b20', to: 'h3' },
    { do: 'lead', from: 'b22', to: 'T-3' },
    { do: 'lead', from: 'DMM1.VΩ', to: 'h5' },
    { do: 'lead', from: 'DMM1.COM', to: 'T-4' },
    { do: 'set', ref: 'PSU1', key: 'power', value: true },
    { do: 'set', ref: 'PSU1', key: 'output', value: true },
    { do: 'record', task: 'p0' },
    { do: 'set', ref: 'SW1', key: 'closed', value: true },
    { do: 'set', ref: 'SW1', key: 'closed', value: false },
    { do: 'record', task: 'p1' },
    { do: 'set', ref: 'SW1', key: 'closed', value: true },
    { do: 'set', ref: 'SW1', key: 'closed', value: false },
    { do: 'record', task: 'p2' },
    { do: 'set', ref: 'SW1', key: 'closed', value: true },
    { do: 'set', ref: 'SW1', key: 'closed', value: false },
    { do: 'record', task: 'p3' },
  ],
};

import { Sketch } from '../sketch.ts';
import type { Experiment, Step, Task } from '../types.ts';

/** The gain is 1 + 10 kΩ / 1 kΩ. The LM741 on 9 V cannot give more than the supply less 1.5 V, which is the swing of the model. */
const GAIN = 11;
const SUPPLY = 9;
const MARGIN = 1.5;
const INPUTS = [0.2, 0.4, 0.6, 1.0] as const;

const diagram = (() => {
  const s = new Sketch('non-inverting-amplifier', 'A non-inverting amplifier');
  s.part('v1', 'dc_voltage', { x: 100, y: 240 }, { voltage: 0.2 }, 90);
  s.part('u1', 'opamp_ideal', { x: 280, y: 200 }, {}, 0);
  s.part('r1', 'resistor', { x: 400, y: 100 }, { resistance: 10000 }, 0);
  s.part('r2', 'resistor', { x: 340, y: 340 }, { resistance: 1000 }, 90);
  s.part('g1', 'ground', { x: 100, y: 360 });
  s.part('g2', 'ground', { x: 340, y: 420 });
  s.wire(s.t('v1', 'P'), s.t('u1', 'INP'), [{ x: 100, y: 180 }]);
  s.wire(s.t('v1', 'N'), s.t('g1', 'G'));
  s.wire(s.t('u1', 'OUT'), s.t('r1', 'B'), [
    { x: 440, y: 200 },
    { x: 440, y: 100 },
  ]);
  s.wire(s.t('r1', 'A'), s.t('u1', 'INN'), [
    { x: 220, y: 100 },
    { x: 220, y: 220 },
  ]);
  s.wire(s.t('u1', 'INN'), s.t('r2', 'A'), [{ x: 340, y: 220 }]);
  s.wire(s.t('r2', 'B'), s.t('g2', 'G'));
  return s.doc;
})();

const id = (vin: number): string => `v${String(vin).replace('.', '_')}`;

const tasks: Task[] = INPUTS.map((vin) => {
  const saturated = GAIN * vin > SUPPLY - MARGIN;
  return {
    id: id(vin),
    label: `Output of the amplifier with the input at ${vin} V`,
    instrument: 'DMM1',
    measure: { kind: 'voltage', plus: 'U1.6', minus: 'PSU1.NEG' },
    expected: saturated ? String(SUPPLY - MARGIN) : "v('U1.OUT','V1.N')",
    with: { V1: vin },
    unit: 'V',
    tolerance: { relative: 0.03, absolute: 0.03 },
    setup: `Set the input supply, PSU2, to ${vin} V.`,
    requires: [
      { kind: 'setting', instrument: 'PSU2', key: 'voltage', within: [vin - 0.005, vin + 0.005] },
    ],
  };
});

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push the LM741 (U1) into the breadboard at f1, the 10 kΩ resistor R1 at b3 and the 1 kΩ resistor R2 at i2.',
    why: 'The LM741 has eight pins: input pins 2 and 3, output pin 6, supply pins 7 and 4. Pin 1 is at the notch.',
    hint: 'Choose each part in the Objects list and type a hole in its hole field.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'partPlaced', ref: 'U1', on: 'board' },
        { kind: 'partPlaced', ref: 'R1', on: 'board' },
        { kind: 'partPlaced', ref: 'R2', on: 'board' },
      ],
    },
  },
  {
    id: 'supply',
    text: 'Set PSU1 to 9 V and connect it to the op-amp: plus to pin 7 and minus to pin 4.',
    why: 'An op-amp needs a supply to give an output. Pin 4 is the negative supply: here it is the ground of the whole circuit.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'setting', instrument: 'PSU1', key: 'voltage', within: [8.95, 9.05] },
        { kind: 'joined', a: 'PSU1.POS', b: 'U1.7' },
        { kind: 'joined', a: 'PSU1.NEG', b: 'U1.4' },
      ],
    },
  },
  {
    id: 'input',
    text: 'Connect the input supply PSU2: plus to the non-inverting input, pin 3, and minus to pin 4.',
    why: 'The signal goes to the non-inverting input and is measured from ground. Here it is a DC voltage that you set.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'PSU2.POS', b: 'U1.3' },
        { kind: 'joined', a: 'PSU2.NEG', b: 'U1.4' },
      ],
    },
  },
  {
    id: 'feedback',
    text: 'Connect R1 from the output, pin 6, to the inverting input, pin 2, and R2 from pin 2 to pin 4.',
    why: 'R1 and R2 are a divider that brings back a part of the output to the inverting input. The op-amp makes its output what it takes to make the two inputs equal.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'R1.A', b: 'U1.6' },
        { kind: 'joined', a: 'R1.B', b: 'U1.2' },
        { kind: 'joined', a: 'R2.A', b: 'U1.2' },
        { kind: 'joined', a: 'R2.B', b: 'U1.4' },
      ],
    },
  },
  {
    id: 'meter',
    text: 'Put DMM1 on DC volts between the output, pin 6, and ground.',
    why: 'The output is read against the same ground as the input.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'meterMode', instrument: 'DMM1', mode: 'vdc' },
        { kind: 'joined', a: 'DMM1.VΩ', b: 'U1.6' },
        { kind: 'joined', a: 'DMM1.COM', b: 'PSU1.NEG' },
      ],
    },
  },
  {
    id: 'power',
    text: 'Switch both supplies on and press Output on each.',
    why: 'The outputs are off when a supply is switched on, so that nothing is energised by surprise.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'outputEnabled', instrument: 'PSU1' },
        { kind: 'outputEnabled', instrument: 'PSU2' },
      ],
    },
  },
  {
    id: 'read',
    text: 'Set PSU2 to 0.2 V, 0.4 V, 0.6 V and 1.0 V. At each setting record the output.',
    why: 'The output is 11 times the input until it reaches the limit of the supply. Then it stops: the amplifier is saturated.',
    done: { kind: 'all', checks: tasks.map((t) => ({ kind: 'recorded', task: t.id }) as const) },
  },
];

export const nonInvertingAmplifier: Experiment = {
  slug: 'non-inverting-amplifier',
  title: 'A non-inverting amplifier and its limit',
  group: 'electronics',
  level: 3,
  minutes: 40,
  objective:
    'Build a non-inverting amplifier of gain 11 from an LM741, measure its output for four input voltages, and see that the output follows the gain until it reaches the limit set by the supply.',
  theory: [
    {
      kind: 'p',
      text: 'With feedback from the output to the inverting input through a divider, an op-amp of high gain makes the voltage at the inverting input equal to that at the non-inverting input. The gain is then set by the two resistors alone.',
    },
    { kind: 'math', latex: 'A = 1 + \\dfrac{R_1}{R_2} \\qquad V_{out} = A\\,V_{in}' },
    {
      kind: 'p',
      text: 'The output cannot go beyond the supply. An LM741 on 9 V stops about 1.5 V short of it, at 7.5 V. An input that asks for more than that gets the limit and not the product: the output is clipped.',
    },
  ],
  requires: {
    parts: ['LM741 op-amp', 'Resistor 10 kΩ', 'Resistor 1 kΩ'],
    instruments: ['2 × DC power supply', 'Digital multimeter'],
  },
  diagram,
  bench: { V1: 'PSU2' },
  compare: false,
  start: [
    { do: 'instrument', type: 'psu', ref: 'PSU1' },
    { do: 'instrument', type: 'psu', ref: 'PSU2' },
    { do: 'instrument', type: 'dmm', ref: 'DMM1' },
    { do: 'part', type: 'ic-dip8', ref: 'U1', x: -300, y: 130, set: { device: 'LM741' } },
    { do: 'part', type: 'resistor', ref: 'R1', x: -250, y: 130, set: { resistance: 10000 } },
    { do: 'part', type: 'resistor', ref: 'R2', x: -200, y: 130, set: { resistance: 1000 } },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'Output of the amplifier against its input',
      columns: [
        { id: 'in', label: 'Input', unit: 'V' },
        { id: 'v', label: 'Output', unit: 'V' },
        { id: 'e', label: 'Expected', unit: 'V' },
      ],
      rows: INPUTS.map((vin) => ({
        label: `Input ${vin} V`,
        cells: {
          in: { kind: 'text', text: String(vin) },
          v: { kind: 'task', task: id(vin) },
          e: { kind: 'expected', task: id(vin) },
        },
      })),
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'What is the gain from your first three readings, and what does 1 + R1 / R2 give?',
      answer:
        'About 11 for each: 2.2 V, 4.4 V and 6.6 V from 0.2 V, 0.4 V and 0.6 V, and 1 + 10 kΩ / 1 kΩ = 11.',
    },
    {
      id: 'q2',
      text: 'At 1.0 V in, the amplifier would give 11 V. What does it give, and why?',
      answer:
        'About 7.5 V. The output cannot go beyond what the 9 V supply allows: an LM741 stops about 1.5 V short of it.',
    },
  ],
  solution: [
    { do: 'seat', ref: 'U1', at: 'f1' },
    { do: 'seat', ref: 'R1', at: 'b3' },
    { do: 'seat', ref: 'R2', at: 'i2' },
    { do: 'set', ref: 'PSU1', key: 'voltage', value: 9 },
    { do: 'lead', from: 'PSU1.POS', to: 'a2' },
    { do: 'lead', from: 'PSU1.NEG', to: 'g4' },
    { do: 'lead', from: 'PSU2.POS', to: 'g3' },
    { do: 'lead', from: 'PSU2.NEG', to: 'h4' },
    { do: 'lead', from: 'c7', to: 'h2' },
    { do: 'lead', from: 'j6', to: 'j4' },
    { do: 'lead', from: 'DMM1.VΩ', to: 'c3' },
    { do: 'lead', from: 'DMM1.COM', to: 'i4' },
    { do: 'set', ref: 'PSU1', key: 'power', value: true },
    { do: 'set', ref: 'PSU1', key: 'output', value: true },
    { do: 'set', ref: 'PSU2', key: 'power', value: true },
    { do: 'set', ref: 'PSU2', key: 'output', value: true },
    ...INPUTS.flatMap((vin) => [
      { do: 'set', ref: 'PSU2', key: 'voltage', value: vin } as const,
      { do: 'record', task: id(vin) } as const,
    ]),
  ],
};

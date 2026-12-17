import { Sketch } from '../sketch.ts';
import type { Experiment, Step, Task } from '../types.ts';

/** The 2N3904 as the engine's transistor: the figures the bench part has. */
const NPN = { saturationCurrent: 6.7e-15, betaForward: 300, betaReverse: 6 };

const diagram = (() => {
  const s = new Sketch('transistor-bias', 'The transistor biased through a resistor');
  s.part('v1', 'dc_voltage', { x: 100, y: 240 }, { voltage: 10 }, 90);
  s.part('r1', 'resistor', { x: 240, y: 120 }, { resistance: 1e6 }, 90);
  s.part('r2', 'resistor', { x: 400, y: 120 }, { resistance: 1000 }, 90);
  s.part('q1', 'bjt_npn', { x: 320, y: 280 }, NPN, 0);
  s.part('g1', 'ground', { x: 100, y: 360 });
  s.part('g2', 'ground', { x: 320, y: 360 });
  s.wire(s.t('v1', 'P'), s.t('r1', 'B'), [
    { x: 100, y: 60 },
    { x: 240, y: 60 },
  ]);
  s.wire(s.t('r1', 'B'), s.t('r2', 'B'), [{ x: 400, y: 60 }]);
  s.wire(s.t('r1', 'A'), s.t('q1', 'B'), [{ x: 240, y: 280 }]);
  s.wire(s.t('r2', 'A'), s.t('q1', 'C'), [{ x: 400, y: 200 }]);
  s.wire(s.t('q1', 'E'), s.t('g2', 'G'));
  s.wire(s.t('v1', 'N'), s.t('g1', 'G'));
  return s.doc;
})();

const tasks: Task[] = [
  {
    id: 'vbe',
    label: 'Voltage from the base to the emitter',
    instrument: 'DMM1',
    measure: { kind: 'voltage', plus: 'Q1.B', minus: 'Q1.E' },
    expected: "v('Q1.B','Q1.E')",
    unit: 'V',
    tolerance: { relative: 0.03 },
    setup: 'Read it with the supply at 10 V.',
    requires: [{ kind: 'setting', instrument: 'PSU1', key: 'voltage', within: [9.99, 10.01] }],
  },
  {
    id: 'vrc',
    label: 'Voltage across R2, which is the collector current times 1 kΩ',
    instrument: 'DMM1',
    measure: { kind: 'voltage', plus: 'R2.B', minus: 'R2.A' },
    expected: "v('R2.B','R2.A')",
    unit: 'V',
    tolerance: { relative: 0.03 },
    setup: 'Read it with the supply at 10 V.',
    requires: [{ kind: 'setting', instrument: 'PSU1', key: 'voltage', within: [9.99, 10.01] }],
  },
  {
    id: 'vce',
    label: 'Voltage from the collector to the emitter',
    instrument: 'DMM1',
    measure: { kind: 'voltage', plus: 'Q1.C', minus: 'Q1.E' },
    expected: "v('Q1.C','Q1.E')",
    unit: 'V',
    tolerance: { relative: 0.03 },
    setup: 'Read it with the supply at 10 V.',
    requires: [{ kind: 'setting', instrument: 'PSU1', key: 'voltage', within: [9.99, 10.01] }],
  },
];

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push Q1, R1 and R2 into the breadboard. Q1 goes in with its flat face towards you: the emitter is the left lead.',
    why: 'The three leads of a transistor are not interchangeable, and a transistor with its leads the wrong way round does not amplify.',
    hint: 'Choose each part in the Objects list and type a hole into the hole field: e10 for Q1, a11 for R1 and a12 for R2.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'partPlaced', ref: 'Q1', on: 'board' },
        { kind: 'partPlaced', ref: 'R1', on: 'board' },
        { kind: 'partPlaced', ref: 'R2', on: 'board' },
      ],
    },
  },
  {
    id: 'wire',
    text: 'Join the supply plus to R1 and R2, the other end of R1 to the base of Q1, the other end of R2 to the collector, and the emitter to the supply minus.',
    why: 'R1 sets the current into the base. The transistor lets about 300 times that current through R2.',
    hint: 'R1 and R2 are in columns 11 and 12: their other ends are in columns 15 and 16, which a jumper joins to each other. Leads are added in the Connections tab.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'PSU1.POS', b: 'R1.B' },
        { kind: 'joined', a: 'R1.B', b: 'R2.B' },
        { kind: 'joined', a: 'R1.A', b: 'Q1.B' },
        { kind: 'joined', a: 'R2.A', b: 'Q1.C' },
        { kind: 'joined', a: 'PSU1.NEG', b: 'Q1.E' },
      ],
    },
  },
  {
    id: 'voltmeter',
    text: 'Set DMM1 to DC volts. Its COM lead goes to the emitter for the first two readings, and its VΩ lead moves to each point to be read.',
    why: 'One meter reads three voltages one after another. The emitter is the common point of the first two.',
    done: { kind: 'meterMode', instrument: 'DMM1', mode: 'vdc' },
  },
  {
    id: 'power',
    text: 'Switch the supply on, set it to 10 V and press Output.',
    why: 'The output is off when the supply is switched on, so that nothing is energised by surprise.',
    done: { kind: 'outputEnabled', instrument: 'PSU1' },
  },
  {
    id: 'read',
    text: 'Read the voltage from base to emitter, across R2, and from collector to emitter, and record them.',
    why: 'V BE is about 0.65 V for a conducting silicon junction. The voltage across R2 gives the collector current, and V CE is what is left of the supply.',
    done: { kind: 'all', checks: tasks.map((t) => ({ kind: 'recorded', task: t.id }) as const) },
  },
];

export const transistorBias: Experiment = {
  slug: 'transistor-bias',
  title: 'The transistor biased through a resistor',
  group: 'electronics',
  level: 3,
  minutes: 40,
  objective:
    'Bias an NPN transistor through a 1 MΩ resistor from the base, and measure the voltage from base to emitter, the voltage across the collector resistor and the voltage from collector to emitter.',
  theory: [
    {
      kind: 'p',
      text: 'The base-emitter junction of a transistor is a diode, so it holds about 0.65 V. The resistor in the base lead sets the base current from the rest of the supply. In the active region the collector current is the current gain times the base current.',
    },
    {
      kind: 'math',
      latex:
        'I_B = \\dfrac{V_{CC} - V_{BE}}{R_1} \\qquad I_C \\approx \\beta\\, I_B \\qquad V_{CE} = V_{CC} - I_C R_2',
    },
    {
      kind: 'p',
      text: 'The gain of a real transistor differs from one to the next by a factor of two or more, so a circuit biased like this has a collector voltage that cannot be predicted well. That is the reason amplifiers are biased in other ways.',
    },
  ],
  requires: {
    parts: ['NPN transistor 2N3904', 'Resistor 1 MΩ', 'Resistor 1 kΩ'],
    instruments: ['DC power supply', 'Digital multimeter'],
  },
  diagram,
  bench: { V1: 'PSU1' },
  start: [
    { do: 'instrument', type: 'psu', ref: 'PSU1' },
    { do: 'instrument', type: 'dmm', ref: 'DMM1' },
    { do: 'part', type: 'resistor', ref: 'R1', x: -300, y: 130, set: { resistance: 1e6 } },
    { do: 'part', type: 'resistor', ref: 'R2', x: -250, y: 130, set: { resistance: 1000 } },
    { do: 'part', type: 'transistor-npn', ref: 'Q1', x: -200, y: 130, set: { model: '2N3904' } },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'The three voltages and the collector current',
      columns: [
        { id: 'vbe', label: 'V BE', unit: 'V' },
        { id: 'vrc', label: 'Voltage across R2', unit: 'V' },
        { id: 'vce', label: 'V CE', unit: 'V' },
        { id: 'ic', label: 'I C = V R2 / 1 kΩ', unit: 'A' },
      ],
      rows: [
        {
          label: 'Supply at 10 V',
          cells: {
            vbe: { kind: 'task', task: 'vbe' },
            vrc: { kind: 'task', task: 'vrc' },
            vce: { kind: 'task', task: 'vce' },
            ic: { kind: 'formula', formula: 'vrc / 1000', unit: 'A' },
          },
        },
      ],
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'From the voltage across R1 and its resistance, work out the base current. How many times larger is the collector current?',
      answer:
        'R1 has about 9.35 V across it, so the base current is about 9.3 µA, and the collector current is about 2.8 mA: about 300 times as large, which is the gain of the transistor.',
    },
    {
      id: 'q2',
      text: 'Is the transistor in saturation? How do you tell from V CE?',
      answer:
        'No. In saturation V CE falls to a few tenths of a volt. Here it is several volts, so the transistor is in its active region.',
    },
  ],
  solution: [
    { do: 'seat', ref: 'Q1', at: 'e10' },
    { do: 'seat', ref: 'R1', at: 'a11' },
    { do: 'seat', ref: 'R2', at: 'a12' },
    { do: 'set', ref: 'PSU1', key: 'power', value: true },
    { do: 'set', ref: 'PSU1', key: 'output', value: true },
    { do: 'set', ref: 'PSU1', key: 'voltage', value: 10 },
    { do: 'lead', from: 'PSU1.POS', to: 'b15' },
    { do: 'lead', from: 'c15', to: 'c16' },
    { do: 'lead', from: 'PSU1.NEG', to: 'a10' },
    { do: 'lead', from: 'DMM1.COM', to: 'b10' },
    { do: 'lead', from: 'DMM1.VΩ', to: 'b11' },
    { do: 'record', task: 'vbe' },
    { do: 'unlead', from: 'DMM1.VΩ', to: 'b11' },
    { do: 'lead', from: 'DMM1.VΩ', to: 'b12' },
    { do: 'record', task: 'vce' },
    { do: 'unlead', from: 'DMM1.VΩ', to: 'b12' },
    { do: 'unlead', from: 'DMM1.COM', to: 'b10' },
    { do: 'lead', from: 'DMM1.VΩ', to: 'd16' },
    { do: 'lead', from: 'DMM1.COM', to: 'd12' },
    { do: 'record', task: 'vrc' },
  ],
};

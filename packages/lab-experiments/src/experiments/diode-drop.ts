import { Sketch } from '../sketch.ts';
import type { Experiment, Step, Task } from '../types.ts';

/** The 1N4148 as the engine's diode: the saturation current and emission coefficient the bench part has. */
const DIODE = { saturationCurrent: 2.52e-9, emissionCoefficient: 1.752 };

const diagram = (() => {
  const s = new Sketch('diode-drop', 'The diode and its forward drop');
  s.part('v1', 'dc_voltage', { x: 100, y: 200 }, { voltage: 5 }, 90);
  s.part('r1', 'resistor', { x: 240, y: 120 }, { resistance: 470 }, 0);
  s.part('d1', 'diode', { x: 380, y: 200 }, DIODE, 90);
  s.part('g1', 'ground', { x: 100, y: 320 });
  s.part('g2', 'ground', { x: 380, y: 320 });
  s.wire(s.t('v1', 'P'), s.t('r1', 'A'), [{ x: 100, y: 120 }]);
  s.wire(s.t('r1', 'B'), s.t('d1', 'A'), [{ x: 380, y: 120 }]);
  s.wire(s.t('d1', 'K'), s.t('g2', 'G'));
  s.wire(s.t('v1', 'N'), s.t('g1', 'G'));
  return s.doc;
})();

const SETTINGS = [2, 5, 9] as const;

const tasks: Task[] = SETTINGS.flatMap((volts) => {
  const requires = [
    { kind: 'setting', instrument: 'PSU1', key: 'voltage', within: [volts - 0.01, volts + 0.01] },
  ] as const;
  return [
    {
      id: `v${volts}`,
      label: `Voltage across D1 with the supply at ${volts} V`,
      instrument: 'DMM1',
      measure: { kind: 'voltage', plus: 'D1.A', minus: 'D1.K' },
      expected: "v('D1.A','D1.K')",
      with: { V1: volts },
      unit: 'V',
      tolerance: { relative: 0.03 },
      setup: `Set the supply to ${volts} V.`,
      requires,
    },
    {
      id: `i${volts}`,
      label: `Current through D1 with the supply at ${volts} V`,
      instrument: 'DMM2',
      measure: { kind: 'current', from: 'PSU1.POS', to: 'R1.A' },
      expected: "i('R1')",
      with: { V1: volts },
      unit: 'A',
      tolerance: { relative: 0.03 },
      setup: `Set the supply to ${volts} V.`,
      requires,
    },
  ];
});

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push R1 and D1 into the breadboard. The band on D1 is its cathode.',
    why: 'A diode passes current one way. The band marks the end the current leaves by.',
    hint: 'Choose R1 and D1 in the Objects list and type a hole into the hole field of each: e1 for R1 and d5 for D1.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'partPlaced', ref: 'R1', on: 'board' },
        { kind: 'partPlaced', ref: 'D1', on: 'board' },
      ],
    },
  },
  {
    id: 'ammeter',
    text: 'Put DMM2 in series: supply plus to the mA socket, COM to R1, R1 to the anode of D1, and the cathode of D1 to the supply minus.',
    why: 'The current has to go through the ammeter, and through the resistor that limits it.',
    hint: 'Leads are added in the Connections tab, for example from PSU1.POS to DMM2.MA.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'PSU1.POS', b: 'DMM2.MA' },
        { kind: 'joined', a: 'DMM2.COM', b: 'R1.A' },
        { kind: 'joined', a: 'R1.B', b: 'D1.A' },
        { kind: 'joined', a: 'PSU1.NEG', b: 'D1.K' },
      ],
    },
  },
  {
    id: 'voltmeter',
    text: 'Put DMM1 across D1: VΩ to the anode and COM to the cathode.',
    why: 'The voltmeter reads the voltage across the diode with the plus lead on the anode, so a forward drop reads as a positive number.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'DMM1.VΩ', b: 'D1.A' },
        { kind: 'joined', a: 'DMM1.COM', b: 'D1.K' },
      ],
    },
  },
  {
    id: 'modes',
    text: 'Set DMM1 to DC volts and DMM2 to DC milliamps.',
    why: 'A meter set to the wrong function reads nothing useful.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'meterMode', instrument: 'DMM1', mode: 'vdc' },
        { kind: 'meterMode', instrument: 'DMM2', mode: 'madc' },
      ],
    },
  },
  {
    id: 'power',
    text: 'Switch the supply on and press Output.',
    why: 'The output is off when the supply is switched on, so that nothing is energised by surprise.',
    done: { kind: 'outputEnabled', instrument: 'PSU1' },
  },
  {
    id: 'read',
    text: 'Set the supply to 2 V, 5 V and 9 V. At each setting read the voltage across D1 and the current, and record both.',
    why: 'The current changes by a factor of ten and more. The voltage across the diode hardly does.',
    done: { kind: 'all', checks: tasks.map((t) => ({ kind: 'recorded', task: t.id }) as const) },
  },
];

export const diodeDrop: Experiment = {
  slug: 'diode-drop',
  title: 'The diode and its forward drop',
  group: 'electronics',
  level: 2,
  minutes: 30,
  objective:
    'Measure the voltage across a silicon diode and the current through it at three settings of the supply, and see that the current changes a great deal while the voltage across the diode changes a little.',
  theory: [
    {
      kind: 'p',
      text: 'The current in a diode grows exponentially with the voltage across it. Over a wide range of current the voltage stays close to 0.6 V to 0.7 V, so the resistor in series sets the current, and the diode takes what is left of the supply.',
    },
    {
      kind: 'math',
      latex: 'I = I_S\\left(e^{V_D / (n V_T)} - 1\\right) \\qquad I = \\dfrac{V - V_D}{R}',
    },
    {
      kind: 'p',
      text: 'The second equation is a straight line and the first a curve. The circuit works where they cross, which the solver finds by iterating.',
    },
  ],
  requires: {
    parts: ['Resistor 470 Ω', 'Diode 1N4148'],
    instruments: ['DC power supply', '2 × Digital multimeter'],
  },
  diagram,
  bench: { V1: 'PSU1' },
  start: [
    { do: 'instrument', type: 'psu', ref: 'PSU1' },
    { do: 'instrument', type: 'dmm', ref: 'DMM1' },
    { do: 'instrument', type: 'dmm', ref: 'DMM2' },
    { do: 'part', type: 'resistor', ref: 'R1', x: -300, y: 130, set: { resistance: 470 } },
    { do: 'part', type: 'diode', ref: 'D1', x: -250, y: 130, set: { model: '1N4148' } },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'Voltage and current of the diode',
      columns: [
        { id: 'v', label: 'Voltage across D1', unit: 'V' },
        { id: 'i', label: 'Current', unit: 'A' },
      ],
      rows: SETTINGS.map((volts) => ({
        label: `Supply at ${volts} V`,
        cells: {
          v: { kind: 'task', task: `v${volts}` },
          i: { kind: 'task', task: `i${volts}` },
        },
      })),
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'How many times larger is the current at 9 V than at 2 V, and how much did the voltage across the diode change?',
      answer:
        'About six times larger, while the voltage across the diode changed by less than a tenth of a volt. The diode takes almost none of the change: the resistor takes it.',
    },
    {
      id: 'q2',
      text: 'Turn the diode round and read the voltage across it again. What do you expect, and why?',
      answer:
        'It reads nearly the whole supply, and the current is almost nothing: a reversed diode does not conduct.',
    },
  ],
  solution: [
    { do: 'seat', ref: 'R1', at: 'e1' },
    { do: 'seat', ref: 'D1', at: 'd5' },
    { do: 'set', ref: 'PSU1', key: 'power', value: true },
    { do: 'set', ref: 'PSU1', key: 'output', value: true },
    { do: 'set', ref: 'DMM2', key: 'mode', value: 'madc' },
    { do: 'lead', from: 'PSU1.POS', to: 'DMM2.MA' },
    { do: 'lead', from: 'DMM2.COM', to: 'b1' },
    { do: 'lead', from: 'PSU1.NEG', to: 'b9' },
    { do: 'lead', from: 'DMM1.VΩ', to: 'a5' },
    { do: 'lead', from: 'DMM1.COM', to: 'a9' },
    ...SETTINGS.flatMap((volts) => [
      { do: 'set', ref: 'PSU1', key: 'voltage', value: volts } as const,
      { do: 'record', task: `v${volts}` } as const,
      { do: 'record', task: `i${volts}` } as const,
    ]),
  ],
};

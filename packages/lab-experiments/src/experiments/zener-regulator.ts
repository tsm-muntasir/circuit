import { Sketch } from '../sketch.ts';
import type { Experiment, Step, Task } from '../types.ts';

const diagram = (() => {
  const s = new Sketch('zener-regulator', 'The Zener diode as a regulator');
  s.part('v1', 'dc_voltage', { x: 100, y: 200 }, { voltage: 12 }, 90);
  s.part('r1', 'resistor', { x: 240, y: 120 }, { resistance: 470 }, 0);
  s.part('dz1', 'zener', { x: 380, y: 200 }, { breakdownVoltage: 5.1 }, 270);
  s.part('g1', 'ground', { x: 100, y: 320 });
  s.part('g2', 'ground', { x: 380, y: 320 });
  s.wire(s.t('v1', 'P'), s.t('r1', 'B'), [{ x: 100, y: 120 }]);
  s.wire(s.t('r1', 'A'), s.t('dz1', 'K'), [{ x: 380, y: 120 }]);
  s.wire(s.t('dz1', 'A'), s.t('g2', 'G'));
  s.wire(s.t('v1', 'N'), s.t('g1', 'G'));
  return s.doc;
})();

const SETTINGS = [9, 12, 15] as const;

const tasks: Task[] = SETTINGS.flatMap((volts) => {
  const requires = [
    { kind: 'setting', instrument: 'PSU1', key: 'voltage', within: [volts - 0.01, volts + 0.01] },
  ] as const;
  return [
    {
      id: `v${volts}`,
      label: `Voltage across DZ1 with the supply at ${volts} V`,
      instrument: 'DMM1',
      measure: { kind: 'voltage', plus: 'DZ1.K', minus: 'DZ1.A' },
      expected: "v('DZ1.K','DZ1.A')",
      with: { V1: volts },
      unit: 'V',
      tolerance: { relative: 0.02 },
      setup: `Set the supply to ${volts} V.`,
      requires,
    },
    {
      id: `i${volts}`,
      label: `Current through R1 with the supply at ${volts} V`,
      instrument: 'DMM2',
      measure: { kind: 'current', from: 'PSU1.POS', to: 'R1.B' },
      expected: "-i('R1')",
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
    text: 'Push R1 and DZ1 into the breadboard, with the band of DZ1 towards R1.',
    why: 'A Zener diode regulates when it is connected backwards: its cathode, the banded end, goes to the supply side.',
    hint: 'Choose R1 and DZ1 in the Objects list and type a hole into the hole field of each: a5 for R1 and d1 for DZ1.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'partPlaced', ref: 'R1', on: 'board' },
        { kind: 'partPlaced', ref: 'DZ1', on: 'board' },
      ],
    },
  },
  {
    id: 'ammeter',
    text: 'Put DMM2 in series: supply plus to the mA socket, COM to R1, R1 to the cathode of DZ1, and the anode of DZ1 to the supply minus.',
    why: 'The current has to go through the ammeter, and through the resistor that limits it.',
    hint: 'Leads are added in the Connections tab, for example from PSU1.POS to DMM2.MA.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'PSU1.POS', b: 'DMM2.MA' },
        { kind: 'joined', a: 'DMM2.COM', b: 'R1.B' },
        { kind: 'joined', a: 'R1.A', b: 'DZ1.K' },
        { kind: 'joined', a: 'PSU1.NEG', b: 'DZ1.A' },
      ],
    },
  },
  {
    id: 'voltmeter',
    text: 'Put DMM1 across DZ1: VΩ to the cathode and COM to the anode.',
    why: 'The voltmeter reads the voltage the Zener holds, with the plus lead on its cathode.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'DMM1.VΩ', b: 'DZ1.K' },
        { kind: 'joined', a: 'DMM1.COM', b: 'DZ1.A' },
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
    text: 'Set the supply to 9 V, 12 V and 15 V. At each setting read the voltage across DZ1 and the current, and record both.',
    why: 'The supply changes by a factor of nearly two. The voltage the Zener holds changes by a few hundredths of a volt.',
    done: { kind: 'all', checks: tasks.map((t) => ({ kind: 'recorded', task: t.id }) as const) },
  },
];

export const zenerRegulator: Experiment = {
  slug: 'zener-regulator',
  title: 'The Zener diode as a regulator',
  group: 'electronics',
  level: 3,
  minutes: 30,
  objective:
    'Measure the voltage across a 5.1 V Zener diode fed through a resistor at three settings of the supply, and see that the voltage across the Zener hardly changes while the current in it changes a great deal.',
  theory: [
    {
      kind: 'p',
      text: 'Connected backwards, a Zener diode passes almost nothing until the voltage across it reaches its breakdown voltage, and then the current rises steeply with very little more voltage. A resistor from the supply sets the current, and the Zener holds the voltage near its breakdown voltage whatever the current is.',
    },
    { kind: 'math', latex: 'I_Z = \\dfrac{V_{in} - V_Z}{R}' },
    {
      kind: 'p',
      text: 'The voltage still rises a little with the current. The change in voltage over the change in current is the dynamic resistance of the Zener, here a few ohms.',
    },
  ],
  requires: {
    parts: ['Resistor 470 Ω', 'Zener diode 5.1 V'],
    instruments: ['DC power supply', '2 × Digital multimeter'],
  },
  diagram,
  bench: { V1: 'PSU1' },
  start: [
    { do: 'instrument', type: 'psu', ref: 'PSU1' },
    { do: 'instrument', type: 'dmm', ref: 'DMM1' },
    { do: 'instrument', type: 'dmm', ref: 'DMM2' },
    { do: 'part', type: 'resistor', ref: 'R1', x: -300, y: 130, set: { resistance: 470 } },
    { do: 'part', type: 'zener', ref: 'DZ1', x: -250, y: 130, set: { breakdownVoltage: 5.1 } },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'Voltage across the Zener and current',
      columns: [
        { id: 'v', label: 'Voltage across DZ1', unit: 'V' },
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
      text: 'The supply rose from 9 V to 15 V. How did the current in the Zener change, and how did the voltage across it change?',
      answer:
        'The current rose from about 8 mA to about 21 mA, and the voltage across the Zener rose by less than a tenth of a volt. The resistor took the rest of the change.',
    },
    {
      id: 'q2',
      text: 'What would happen with a supply of 5 V, and why?',
      answer:
        'The Zener would not reach its breakdown voltage, so it would pass almost no current and the voltage across it would be about the supply, less what the meter takes. It regulates only when the supply is above its breakdown voltage.',
    },
  ],
  solution: [
    { do: 'seat', ref: 'R1', at: 'a5' },
    { do: 'seat', ref: 'DZ1', at: 'd1' },
    { do: 'set', ref: 'PSU1', key: 'power', value: true },
    { do: 'set', ref: 'PSU1', key: 'output', value: true },
    { do: 'set', ref: 'DMM2', key: 'mode', value: 'madc' },
    { do: 'lead', from: 'PSU1.POS', to: 'DMM2.MA' },
    { do: 'lead', from: 'DMM2.COM', to: 'b9' },
    { do: 'lead', from: 'PSU1.NEG', to: 'b1' },
    { do: 'lead', from: 'DMM1.VΩ', to: 'c5' },
    { do: 'lead', from: 'DMM1.COM', to: 'c1' },
    ...SETTINGS.flatMap((volts) => [
      { do: 'set', ref: 'PSU1', key: 'voltage', value: volts } as const,
      { do: 'record', task: `v${volts}` } as const,
      { do: 'record', task: `i${volts}` } as const,
    ]),
  ],
};

import { Sketch } from '../sketch.ts';
import type { Check, Experiment, Step, Task } from '../types.ts';
import { partIs, psuAt, psuOn, recorded, setPsu, voltageTask, within } from './anaKit.ts';

const LINE = [9, 12, 15] as const;
const LOADS = [470, 220, 100] as const;
const RS = 220;

const diagram = (() => {
  const s = new Sketch('zener-regulation', 'A Zener voltage regulator');
  s.part('v1', 'dc_voltage', { x: 100, y: 200 }, { voltage: 12 }, 90);
  s.part('r1', 'resistor', { x: 240, y: 120 }, { resistance: RS }, 180);
  s.part('r2', 'resistor', { x: 440, y: 200 }, { resistance: 1000 }, 270);
  s.part('dz1', 'zener', { x: 340, y: 200 }, { breakdownVoltage: 5.1 }, 90);
  s.part('g1', 'ground', { x: 100, y: 320 });
  s.part('g2', 'ground', { x: 340, y: 320 });
  s.part('g3', 'ground', { x: 440, y: 320 });
  s.wire(s.t('v1', 'P'), s.t('r1', 'B'), [{ x: 100, y: 120 }]);
  s.wire(s.t('r1', 'A'), s.t('dz1', 'K'), [{ x: 340, y: 120 }]);
  s.wire(s.t('r1', 'A'), s.t('r2', 'B'), [{ x: 440, y: 120 }]);
  s.wire(s.t('dz1', 'A'), s.t('g2', 'G'));
  s.wire(s.t('r2', 'A'), s.t('g3', 'G'));
  s.wire(s.t('v1', 'N'), s.t('g1', 'G'));
  return s.doc;
})();

const out = (supply: string, load: string): string =>
  `zreg('out',part('DZ1','breakdownVoltage'),${supply},part('R1','resistance'),${load})`;
const loadIs = (ohms: number): Check => partIs('R2', 'resistance', ohms);

const tasks: Task[] = [
  ...LINE.map((v) =>
    voltageTask({
      id: `vo-line-${v}`,
      label: `Output voltage with the supply at ${v} V and the load at 1 kΩ`,
      meter: 'DMM1',
      plus: 'R2.A',
      minus: 'R2.B',
      expected: out(String(v), "part('R2','resistance')"),
      tolerance: within(0.01, 0.01),
      requires: [psuAt('PSU1', v), loadIs(1000)],
      setup: `Set the supply to ${v} V and the load R2 to 1 kΩ.`,
    }),
  ),
  ...LOADS.map((ohms) =>
    voltageTask({
      id: `vo-load-${ohms}`,
      label: `Output voltage with the supply at 12 V and the load at ${ohms} Ω`,
      meter: 'DMM1',
      plus: 'R2.A',
      minus: 'R2.B',
      expected: out("part('PSU1','voltage')", "part('R2','resistance')"),
      tolerance: within(0.01, 0.01),
      requires: [psuAt('PSU1', 12), loadIs(ohms)],
      setup: `Set the supply to 12 V and the load R2 to ${ohms} Ω.`,
    }),
  ),
  voltageTask({
    id: 'vrs-100',
    label: 'Voltage across R1 with the supply at 12 V and the load at 100 Ω',
    meter: 'DMM2',
    plus: 'R1.B',
    minus: 'R1.A',
    expected: `(part('PSU1','voltage') - zreg('out',part('DZ1','breakdownVoltage'),part('PSU1','voltage'),part('R1','resistance'),part('R2','resistance')))`,
    tolerance: within(0.01, 0.02),
    requires: [psuAt('PSU1', 12), loadIs(100)],
    setup: 'Set the supply to 12 V and the load R2 to 100 Ω.',
  }),
];

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push the Zener diode DZ1 into the breadboard from column 1 (anode) to column 5 (cathode), R1 (220 Ω) from column 5 to column 9, and the load R2 (1 kΩ) from column 1 to column 5, below DZ1.',
    why: 'R1 drops the surplus voltage and the Zener diode, across the load, holds the output at its Zener voltage.',
    hint: 'Type b1 for DZ1, a5 for R1 and d1 for R2.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'partPlaced', ref: 'DZ1', on: 'board' },
        { kind: 'partPlaced', ref: 'R1', on: 'board' },
        { kind: 'partPlaced', ref: 'R2', on: 'board' },
        { kind: 'joined', a: 'R1.A', b: 'DZ1.K' },
        { kind: 'joined', a: 'R2.B', b: 'DZ1.K' },
      ],
    },
  },
  {
    id: 'supply',
    text: 'Join the plus of the supply to R1 (column 9) and its minus to column 1. Switch it on.',
    why: 'The input is joined to R1 and the common to the anode of the Zener diode and the load.',
    hint: 'Leads from PSU1.POS to c9 and PSU1.NEG to c1.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'PSU1.POS', b: 'R1.B' },
        { kind: 'joined', a: 'PSU1.NEG', b: 'DZ1.A' },
        { kind: 'outputEnabled', instrument: 'PSU1' },
      ],
    },
  },
  {
    id: 'meters',
    text: 'Join DMM1 across the load (VΩ to column 5, COM to column 1) and DMM2 across R1 (VΩ to column 9, COM to column 5), on DC volts.',
    why: 'DMM1 reads the output. DMM2 reads the current from the supply: the voltage across R1 over 220 Ω.',
    hint: 'Leads from DMM1.VΩ to e5, DMM1.COM to e1, DMM2.VΩ to d9 and DMM2.COM to c5.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'DMM1.VΩ', b: 'R2.B' },
        { kind: 'joined', a: 'DMM1.COM', b: 'R2.A' },
        { kind: 'joined', a: 'DMM2.VΩ', b: 'R1.B' },
        { kind: 'joined', a: 'DMM2.COM', b: 'R1.A' },
        { kind: 'meterMode', instrument: 'DMM1', mode: 'vdc' },
        { kind: 'meterMode', instrument: 'DMM2', mode: 'vdc' },
      ],
    },
  },
  {
    id: 'line',
    text: 'With the load at 1 kΩ, set the supply to 9 V, 12 V and 15 V and read the output at each.',
    why: 'Line regulation is how little the output changes when the input does. Three volts of input make a change of the output of a few millivolts: the Zener diode takes up the difference in R1.',
    done: recorded(LINE.map((v) => `vo-line-${v}`)),
  },
  {
    id: 'load',
    text: 'With the supply at 12 V, change the load R2 to 470 Ω, 220 Ω and 100 Ω in turn, and read the output at each. Read the voltage across R1 at 100 Ω.',
    why: 'Load regulation is how little the output changes when the load current does. The heavier the load, the less is left for the Zener diode, until at 100 Ω there is none and the regulator has stopped regulating. At 100 Ω R1 also dissipates 0.31 W, more than the 0.25 W of a quarter-watt resistor: read it, and put the load back to 1 kΩ.',
    done: recorded([...LOADS.map((r) => `vo-load-${r}`), 'vrs-100']),
  },
];

export const zenerRegulation: Experiment = {
  slug: 'zener-regulation',
  title: 'Zener voltage regulator: line and load regulation',
  group: 'electronics',
  level: 3,
  minutes: 45,
  objective:
    'Build a Zener diode shunt regulator and measure its line regulation (the change of its output with its input) and its load regulation (the change with its load), find the load at which it stops regulating, and compare each reading with the closed-form solution of the circuit.',
  theory: [
    {
      kind: 'p',
      text: 'A series resistor R_S and a Zener diode across the load R_L make a regulator. The diode takes whatever current the load does not: I_Z = (V_in − V_out) / R_S − V_out / R_L. As long as I_Z stays above the knee, a few milliamperes, V_out is the Zener voltage plus the small rise of its exponential. The Thevenin source seen by the diode is V_in R_L / (R_S + R_L) behind R_S ‖ R_L, and the loop is solved with the diode’s equation.',
    },
    {
      kind: 'math',
      latex:
        'V_{out} \\approx V_Z + r_z I_Z, \\quad \\dfrac{\\Delta V_{out}}{\\Delta V_{in}} \\approx \\dfrac{r_z}{R_S + r_z}, \\quad \\dfrac{\\Delta V_{out}}{\\Delta I_L} \\approx -r_z',
    },
    {
      kind: 'p',
      text: 'When the load is so heavy that V_in R_L / (R_S + R_L) falls below V_Z, the diode takes nothing: the output is the divider’s, and the regulation is lost.',
    },
  ],
  requires: {
    parts: [
      'Zener diode 5.1 V',
      'Resistor 220 Ω',
      'Resistor 1 kΩ (the load, changed to 470, 220 and 100 Ω)',
    ],
    instruments: ['DC power supply', 'Multimeter (2)'],
  },
  diagram,
  reference: 'topology',
  bench: { V1: 'PSU1' },
  start: [
    { do: 'instrument', type: 'psu', ref: 'PSU1' },
    { do: 'instrument', type: 'dmm', ref: 'DMM1' },
    { do: 'instrument', type: 'dmm', ref: 'DMM2' },
    { do: 'part', type: 'resistor', ref: 'R1', x: -300, y: 130, set: { resistance: RS } },
    { do: 'part', type: 'resistor', ref: 'R2', x: -250, y: 130, set: { resistance: 1000 } },
    { do: 'part', type: 'zener', ref: 'DZ1', x: -200, y: 130, set: { breakdownVoltage: 5.1 } },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'Line regulation, load 1 kΩ',
      columns: [
        { id: 'vin', label: 'Input', unit: 'V' },
        { id: 'vo', label: 'Output', unit: 'V' },
        { id: 've', label: 'Expected', unit: 'V' },
      ],
      rows: LINE.map((v) => ({
        label: `${v} V`,
        cells: {
          vin: { kind: 'text', text: String(v) },
          vo: { kind: 'task', task: `vo-line-${v}` },
          ve: { kind: 'expected', task: `vo-line-${v}` },
        },
      })),
    },
    {
      title: 'Load regulation, input 12 V',
      columns: [
        { id: 'rl', label: 'Load', unit: 'Ω' },
        { id: 'vo', label: 'Output', unit: 'V' },
        { id: 've', label: 'Expected', unit: 'V' },
      ],
      rows: LOADS.map((r) => ({
        label: `${r} Ω`,
        cells: {
          rl: { kind: 'text', text: String(r) },
          vo: { kind: 'task', task: `vo-load-${r}` },
          ve: { kind: 'expected', task: `vo-load-${r}` },
        },
      })),
    },
    {
      title: 'Regulation',
      columns: [
        { id: 'line', label: 'Line regulation, 9 V to 15 V', unit: 'mV/V' },
        { id: 'linee', label: 'Expected', unit: 'mV/V' },
        { id: 'load', label: 'Change of the output, 470 Ω to 220 Ω', unit: 'mV' },
        { id: 'loade', label: 'Expected', unit: 'mV' },
      ],
      rows: [
        {
          label: 'Measured',
          cells: {
            line: {
              kind: 'formula',
              formula: "(t('vo-line-15') - t('vo-line-9')) / 6 * 1000",
              unit: '',
              digits: 3,
            },
            linee: {
              kind: 'formula',
              formula: "(e('vo-line-15') - e('vo-line-9')) / 6 * 1000",
              unit: '',
              digits: 3,
            },
            load: {
              kind: 'formula',
              formula: "(t('vo-load-470') - t('vo-load-220')) * 1000",
              unit: '',
              digits: 3,
            },
            loade: {
              kind: 'formula',
              formula: "(e('vo-load-470') - e('vo-load-220')) * 1000",
              unit: '',
              digits: 3,
            },
          },
        },
      ],
    },
  ],
  expectedObservations: [
    'With the load at 1 kΩ the output is about 5.2 V at 9 V in, 5.25 V at 12 V and 5.3 V at 15 V: the line regulation is about 20 mV a volt.',
    'The output at 470 Ω and 220 Ω is about 5.2 V: the load current doubles and the output falls by a few millivolts.',
    'At 100 Ω the output is 3.75 V: the diode has stopped conducting and the output is the divider’s, 12 V × 100 / 320.',
    'The voltage across R1 at 100 Ω is 8.2 V: all the current of 37 mA goes into the load.',
  ],
  equations: [
    {
      label: 'Diode current',
      latex: 'I_Z = \\dfrac{V_{in} - V_{out}}{R_S} - \\dfrac{V_{out}}{R_L}',
    },
    {
      label: 'Line regulation',
      latex: '\\dfrac{\\Delta V_{out}}{\\Delta V_{in}} \\approx \\dfrac{r_z}{R_S}',
    },
    { label: 'Load regulation', latex: '\\dfrac{\\Delta V_{out}}{\\Delta I_L} \\approx -r_z' },
  ],
  analysis: [
    {
      kind: 'p',
      text: 'The third table works out the line regulation from the first two readings and from the closed form. Do the same for the load: a change of 20 mV is less than the resolution of the meter on its 40 V range, so the table gives a few millivolts of uncertainty. Change R1 to 100 Ω and see that the regulation gets better (the diode current is larger and r_z smaller) but the diode’s dissipation, which is on the rating of the part, goes up.',
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'What limits the range of the load of a Zener regulator?',
      answer:
        'The current that R_S passes has to cover the load and leave a few milliamperes for the diode. At the heaviest load, V_in R_L / (R_S + R_L) falls to V_Z and the regulation is lost.',
    },
    {
      id: 'q2',
      text: 'Why is the output a little higher at 15 V than at 9 V?',
      answer:
        'The diode’s voltage rises with its current by r_z = 1.5 V_T / I_Z plus 1 Ω: more input, more current in the diode, and a slightly higher voltage across it.',
    },
    {
      id: 'q3',
      text: 'What is the power in the Zener diode with no load at 15 V, and is it within its half-watt rating?',
      answer:
        'The current is about (15 − 5.3) / 220 = 44 mA, and the power 44 mA × 5.3 V = 0.23 W: about half the rating.',
    },
  ],
  solution: [
    { do: 'seat', ref: 'DZ1', at: 'b1' },
    { do: 'seat', ref: 'R1', at: 'a5' },
    { do: 'seat', ref: 'R2', at: 'd1' },
    { do: 'lead', from: 'PSU1.POS', to: 'c9' },
    { do: 'lead', from: 'PSU1.NEG', to: 'c1' },
    ...psuOn('PSU1'),
    { do: 'lead', from: 'DMM1.VΩ', to: 'e5' },
    { do: 'lead', from: 'DMM1.COM', to: 'e1' },
    { do: 'set', ref: 'DMM1', key: 'mode', value: 'vdc' },
    { do: 'lead', from: 'DMM2.VΩ', to: 'd9' },
    { do: 'lead', from: 'DMM2.COM', to: 'c5' },
    { do: 'set', ref: 'DMM2', key: 'mode', value: 'vdc' },
    ...LINE.flatMap((v) => [setPsu('PSU1', v), { do: 'record', task: `vo-line-${v}` } as const]),
    setPsu('PSU1', 12),
    ...LOADS.flatMap((r) => [
      { do: 'set', ref: 'R2', key: 'resistance', value: r } as const,
      { do: 'record', task: `vo-load-${r}` } as const,
    ]),
    { do: 'record', task: 'vrs-100' },
    { do: 'set', ref: 'R2', key: 'resistance', value: 1000 },
  ],
};

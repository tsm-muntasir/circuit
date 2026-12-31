import { Sketch } from '../sketch.ts';
import type { Experiment, SolutionStep, Step, Task } from '../types.ts';
import { modelIs, partIs, psuOn, recorded, setPsu, within } from './anaKit.ts';

const LINE = [8, 12, 16, 20] as const;
const LOADS = [1000, 100, 15] as const;
const REFERENCE = 5;

const diagram = (() => {
  const s = new Sketch(
    'regulator-characteristics',
    'A 7805 regulator, its load and a 5 V reference',
  );
  s.part('v1', 'dc_voltage', { x: 100, y: 200 }, { voltage: 10 }, 90);
  s.part('v2', 'dc_voltage', { x: 240, y: 200 }, { voltage: REFERENCE }, 90);
  s.part('r1', 'resistor', { x: 380, y: 200 }, { resistance: 100 }, 90);
  s.part('g1', 'ground', { x: 100, y: 320 });
  s.part('g2', 'ground', { x: 240, y: 320 });
  s.part('g3', 'ground', { x: 380, y: 320 });
  s.wire(s.t('v1', 'N'), s.t('g1', 'G'));
  s.wire(s.t('v2', 'N'), s.t('g2', 'G'));
  s.wire(s.t('v2', 'P'), s.t('r1', 'B'), [
    { x: 240, y: 120 },
    { x: 380, y: 120 },
  ]);
  s.wire(s.t('r1', 'A'), s.t('g3', 'G'));
  return s.doc;
})();

/**
 * The output less the reference, which is what the multimeter reads. The ammeter in the input is 1 ohm, which takes its drop
 * from the input of the regulator: the input is the supply less the input current times 1 Ω.
 */
const above = (model: string, vin: string, load: string): string =>
  `reg('out',${model},${vin}-reg('iin',${model},${vin},${load}),${load})-part('PSU2','voltage')`;
const MODEL = "part('U1','model')";
const LOAD = "part('R1','resistance')";

const reference = (volts = REFERENCE) => ({
  kind: 'setting' as const,
  instrument: 'PSU2',
  key: 'voltage',
  within: [volts - 0.0006, volts + 0.0006] as const,
});
const inputAt = (volts: number) => ({
  kind: 'setting' as const,
  instrument: 'PSU1',
  key: 'voltage',
  within: [volts - 0.006, volts + 0.006] as const,
});

function compared(
  id: string,
  label: string,
  setup: string,
  vin: number,
  ohms: number,
  tol: number,
): Task {
  return {
    id,
    label,
    instrument: 'DMM1',
    measure: { kind: 'voltage', plus: 'R1.A', minus: 'PSU2.POS' },
    expected: above(MODEL, "part('PSU1','voltage')", LOAD),
    unit: 'V',
    tolerance: within(0.05, tol),
    requires: [inputAt(vin), reference(), partIs('R1', 'resistance', ohms), modelIs('U1', '7805')],
    setup,
  };
}

const tasks: Task[] = [
  ...LINE.map((v) =>
    compared(
      `vo-line-${v}`,
      `Output less 5 V with the input at ${v} V and the load at 100 Ω`,
      `Set PSU1 to ${v} V, PSU2 to 5.000 V and R1 to 100 Ω.`,
      v,
      100,
      0.0006,
    ),
  ),
  ...LOADS.map((r) =>
    compared(
      `vo-load-${r}`,
      `Output less 5 V with the input at 10 V and the load at ${r} Ω`,
      `Set PSU1 to 10 V, PSU2 to 5.000 V and R1 to ${r} Ω.`,
      10,
      r,
      0.0006,
    ),
  ),
  {
    id: 'iin-15',
    label: 'Current into the regulator with the input at 10 V and the load at 15 Ω',
    instrument: 'DMM2',
    measure: { kind: 'current', from: 'PSU1.POS', to: 'U1.IN' },
    expected: `reg('iin',${MODEL},part('PSU1','voltage'),${LOAD})`,
    unit: 'A',
    tolerance: within(0.03, 0.002),
    requires: [inputAt(10), partIs('R1', 'resistance', 15), modelIs('U1', '7805')],
    setup: 'Set PSU1 to 10 V and R1 to 15 Ω, with DMM2 on its mA range in series with the input.',
  },
  compared(
    'vo-drop-6.5',
    'Output less 5 V with the input at 6.5 V and the load at 100 Ω (dropout)',
    'Set PSU1 to 6.5 V, PSU2 to 5.000 V and R1 to 100 Ω.',
    6.5,
    100,
    0.04,
  ),
  compared(
    'vo-drop-6',
    'Output less 5 V with the input at 6 V and the load at 100 Ω (dropout)',
    'Set PSU1 to 6 V, PSU2 to 5.000 V and R1 to 100 Ω.',
    6,
    100,
    0.04,
  ),
  compared(
    'vo-short',
    'Output less 5 V with the input at 10 V and the load at 1 Ω (a short)',
    'Set PSU1 to 10 V, PSU2 to 5.000 V and R1 to 1 Ω.',
    10,
    1,
    0.03,
  ),
  {
    id: 'vo-7812',
    label: 'Output of the 7812 less 12 V with the input at 15 V and the load at 1 kΩ',
    instrument: 'DMM1',
    measure: { kind: 'voltage', plus: 'R1.A', minus: 'PSU2.POS' },
    expected: above(MODEL, "part('PSU1','voltage')", LOAD),
    unit: 'V',
    tolerance: within(0.05, 0.0008),
    requires: [inputAt(15), reference(12), partIs('R1', 'resistance', 1000), modelIs('U1', '7812')],
    setup: 'Change the model of U1 to 7812, and set PSU1 to 15 V, PSU2 to 12.000 V and R1 to 1 kΩ.',
  },
];

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push the regulator U1 (7805) into the breadboard at e1 (input in column 1, common in 2, output in 3) and the load R1 (100 Ω) from column 10 to column 14. Join column 3 to column 10 and column 14 to column 2.',
    why: 'The regulator has three pins: the unregulated input, the common that both the input and the output are measured from, and the regulated output. The load goes from the output to the common.',
    hint: 'Type e1 for U1 and a10 for R1; add jumpers from c3 to c10 and from b14 to b2.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'partPlaced', ref: 'U1', on: 'board' },
        { kind: 'partPlaced', ref: 'R1', on: 'board' },
        { kind: 'joined', a: 'U1.OUT', b: 'R1.A' },
        { kind: 'joined', a: 'U1.COM', b: 'R1.B' },
      ],
    },
  },
  {
    id: 'supply',
    text: 'Join the plus of PSU1 to the mA socket of DMM2, and COM of DMM2 to the input of the regulator (column 1). Join the minus of PSU1 and the minus of PSU2 to the common (column 2). Switch both supplies on.',
    why: 'DMM2 is an ammeter in series with the input. PSU2, set to exactly 5.000 V, is a reference: the multimeter will read the difference between it and the output.',
    hint: 'Leads from PSU1.POS to DMM2.MA, DMM2.COM to b1, PSU1.NEG to a2 and PSU2.NEG to c2.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'PSU1.POS', b: 'DMM2.MA' },
        { kind: 'joined', a: 'DMM2.COM', b: 'U1.IN' },
        { kind: 'joined', a: 'PSU1.NEG', b: 'U1.COM' },
        { kind: 'joined', a: 'PSU2.NEG', b: 'U1.COM' },
        { kind: 'outputEnabled', instrument: 'PSU1' },
        { kind: 'outputEnabled', instrument: 'PSU2' },
      ],
    },
  },
  {
    id: 'meter',
    text: 'Join the VΩ socket of DMM1 to the output (column 3) and its COM socket to the plus of PSU2. Set DMM1 to DC volts and DMM2 to DC milliamperes.',
    why: 'The output is 5 V and the meter reads to 10 mV on its 40 V range. Measured against a 5.000 V reference, the difference is a few millivolts, and the meter reads it on its 400 mV range with a resolution of 0.1 mV: that is how the small effects of line and load regulation are seen.',
    hint: 'Leads from DMM1.VΩ to d3 and DMM1.COM to PSU2.POS.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'DMM1.VΩ', b: 'U1.OUT' },
        { kind: 'joined', a: 'DMM1.COM', b: 'PSU2.POS' },
        { kind: 'meterMode', instrument: 'DMM1', mode: 'vdc' },
        { kind: 'meterMode', instrument: 'DMM2', mode: 'madc' },
      ],
    },
  },
  {
    id: 'line',
    text: 'Set PSU2 to 5.000 V. With the load at 100 Ω, set PSU1 to 8, 12, 16 and 20 V in turn and read the output against the reference.',
    why: 'Line regulation is the change of the output for a change of the input: a few hundredths of a millivolt for each volt. The reading is the output less 5 V, in millivolts.',
    done: recorded(LINE.map((v) => `vo-line-${v}`)),
  },
  {
    id: 'load',
    text: 'With the input at 10 V, change the load R1 to 1 kΩ, 100 Ω and 15 Ω in turn and read the output against the reference. At 15 Ω read the current in DMM2.',
    why: 'Load regulation is the change of the output for a change of the load current. The regulator’s output resistance of 0.02 Ω turns 333 mA into 7 mV. The input current is the load current and the quiescent current: the regulator is a series pass element and takes in what it gives out.',
    done: recorded([...LOADS.map((r) => `vo-load-${r}`), 'iin-15']),
  },
  {
    id: 'dropout',
    text: 'With the load at 100 Ω, set the input to 6.5 V and then 6 V and read the output against the reference.',
    why: 'The regulator needs its input to be about 2 V above its output. Below that the output follows the input, less 2 V: the regulator has no headroom left.',
    done: recorded(['vo-drop-6.5', 'vo-drop-6']),
  },
  {
    id: 'short',
    text: 'Set the input to 10 V and the load R1 to 1 Ω, and read the output against the reference. Read the finding on the Connections tab.',
    why: 'A short asks for 5 A. The regulator limits its current to 2.2 A, and with 7.8 V across it dissipates 17 W: its junction would pass 150 °C in a fraction of a second in free air, and the thermal shutdown switches the output off.',
    done: recorded(['vo-short']),
  },
  {
    id: 'other',
    text: 'Change the model of U1 to 7812, the load R1 to 1 kΩ, the input to 15 V and PSU2 to 12.000 V, and read the output against the reference.',
    why: 'The 7812 is the same regulator with another reference: the expected values follow the model you have set.',
    done: recorded(['vo-7812']),
  },
];

const solution: SolutionStep[] = [
  { do: 'seat', ref: 'U1', at: 'e1' },
  { do: 'seat', ref: 'R1', at: 'a10' },
  { do: 'lead', from: 'c3', to: 'c10' },
  { do: 'lead', from: 'b14', to: 'b2' },
  { do: 'lead', from: 'PSU1.POS', to: 'DMM2.MA' },
  { do: 'lead', from: 'DMM2.COM', to: 'b1' },
  { do: 'lead', from: 'PSU1.NEG', to: 'a2' },
  { do: 'lead', from: 'PSU2.NEG', to: 'c2' },
  ...psuOn('PSU1'),
  ...psuOn('PSU2'),
  setPsu('PSU2', REFERENCE),
  { do: 'lead', from: 'DMM1.VΩ', to: 'd3' },
  { do: 'lead', from: 'DMM1.COM', to: 'PSU2.POS' },
  { do: 'set', ref: 'DMM1', key: 'mode', value: 'vdc' },
  { do: 'set', ref: 'DMM2', key: 'mode', value: 'madc' },
  { do: 'set', ref: 'R1', key: 'resistance', value: 100 },
  ...LINE.flatMap((v) => [setPsu('PSU1', v), { do: 'record', task: `vo-line-${v}` } as const]),
  setPsu('PSU1', 10),
  ...LOADS.flatMap((r) => [
    { do: 'set', ref: 'R1', key: 'resistance', value: r } as const,
    { do: 'record', task: `vo-load-${r}` } as const,
  ]),
  { do: 'record', task: 'iin-15' },
  { do: 'set', ref: 'R1', key: 'resistance', value: 100 },
  setPsu('PSU1', 6.5),
  { do: 'record', task: 'vo-drop-6.5' },
  setPsu('PSU1', 6),
  { do: 'record', task: 'vo-drop-6' },
  setPsu('PSU1', 10),
  { do: 'set', ref: 'R1', key: 'resistance', value: 1 },
  { do: 'record', task: 'vo-short' },
  { do: 'set', ref: 'U1', key: 'model', value: '7812' },
  { do: 'set', ref: 'R1', key: 'resistance', value: 1000 },
  setPsu('PSU1', 15),
  setPsu('PSU2', 12),
  { do: 'record', task: 'vo-7812' },
];

export const regulatorCharacteristics: Experiment = {
  slug: 'regulator-characteristics',
  title: 'Voltage regulator characteristics: 7805 and 7812',
  group: 'electronics',
  level: 3,
  minutes: 60,
  objective:
    'Measure the line regulation, the load regulation, the dropout and the input current of a 7805 three-terminal regulator against a 5 V reference, see its current limit and thermal shutdown act on a short circuit, and repeat with a 7812. Compare each reading with the regulator’s published figures solved as closed forms.',
  theory: [
    {
      kind: 'p',
      text: 'A linear regulator holds its output at a reference voltage by controlling a series pass element between input and output. Its output moves a little with its input (line regulation, a few tenths of a millivolt a volt, and so a ripple rejection of 75 dB) and with its load (the output resistance, 0.02 Ω for the 7805, and so load regulation). It needs its input to be above its output by the dropout, about 2 V. The pass element carries the load current from the input to the output, so the regulator dissipates P = (V_in − V_out) I_out and the junction temperature is T_j = T_a + P θ_JA, 65 °C/W for a TO-220 in free air. Above 150 °C the regulator shuts down, and it limits its output current to 2.2 A.',
    },
    {
      kind: 'math',
      latex:
        'V_{out} = V_{nom} + k_L (V_{in} - V_{ref}) - I_{out} R_o, \\quad k_L \\approx 1.7\\times 10^{-4}, \\quad P = (V_{in} - V_{out}) I_{out} + V_{in} I_Q, \\quad T_j = T_a + \\theta_{JA} P',
    },
    {
      kind: 'p',
      text: 'The multimeter reads the output against a second supply set to 5.000 V. The reading is the output less 5 V, which is a few millivolts, and on its 400 mV range the meter has a resolution of 0.1 mV: the small effects of regulation are visible because the large part has been taken away.',
    },
  ],
  requires: {
    parts: ['Regulator 7805 (and 7812)', 'Resistor 100 Ω (changed to 1 kΩ, 15 Ω and 1 Ω)'],
    instruments: ['DC power supply (2)', 'Multimeter (2)'],
  },
  diagram,
  reference: 'topology',
  compare: false,
  bench: {},
  start: [
    { do: 'setting', key: 'damage', value: false },
    { do: 'instrument', type: 'psu', ref: 'PSU1', set: { currentLimit: 3 } },
    { do: 'instrument', type: 'psu', ref: 'PSU2' },
    { do: 'instrument', type: 'dmm', ref: 'DMM1' },
    { do: 'instrument', type: 'dmm', ref: 'DMM2' },
    { do: 'part', type: 'regulator', ref: 'U1', x: -300, y: 130, set: { model: '7805' } },
    { do: 'part', type: 'resistor', ref: 'R1', x: -230, y: 130, set: { resistance: 100 } },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'Line regulation (load 100 Ω)',
      columns: [
        { id: 'vin', label: 'Input', unit: 'V' },
        { id: 'vo', label: 'Output less 5 V', unit: 'V' },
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
      title: 'Load regulation (input 10 V)',
      columns: [
        { id: 'rl', label: 'Load', unit: 'Ω' },
        { id: 'vo', label: 'Output less 5 V', unit: 'V' },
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
      title: 'Regulation, efficiency and heat',
      columns: [
        { id: 'line', label: 'Line regulation, 8 V to 20 V', unit: 'mV/V' },
        { id: 'linee', label: 'Expected', unit: 'mV/V' },
        { id: 'load', label: 'Load regulation, 1 kΩ to 15 Ω', unit: 'mV' },
        { id: 'loade', label: 'Expected', unit: 'mV' },
        { id: 'eff', label: 'Efficiency at 15 Ω', unit: '%' },
        { id: 'tj', label: 'Junction temperature at 15 Ω', unit: '°C' },
      ],
      rows: [
        {
          label: 'Readings',
          cells: {
            line: {
              kind: 'formula',
              formula: "(t('vo-line-20') - t('vo-line-8')) / 12 * 1000",
              unit: '',
              digits: 3,
            },
            linee: {
              kind: 'formula',
              formula: "(e('vo-line-20') - e('vo-line-8')) / 12 * 1000",
              unit: '',
              digits: 3,
            },
            load: {
              kind: 'formula',
              formula: "(t('vo-load-1000') - t('vo-load-15')) * 1000",
              unit: '',
              digits: 3,
            },
            loade: {
              kind: 'formula',
              formula: "(e('vo-load-1000') - e('vo-load-15')) * 1000",
              unit: '',
              digits: 3,
            },
            eff: {
              kind: 'formula',
              formula:
                "100 * ((t('vo-load-15') + 5) * ((t('vo-load-15') + 5) / 15)) / (10 * t('iin-15'))",
              unit: '',
              digits: 3,
            },
            tj: {
              kind: 'formula',
              formula:
                "25 + 65 * ((10 - (t('vo-load-15') + 5)) * ((t('vo-load-15') + 5) / 15) + 10 * (t('iin-15') - (t('vo-load-15') + 5) / 15))",
              unit: '',
              digits: 3,
            },
          },
        },
      ],
    },
  ],
  expectedObservations: [
    'The output is 5.0000 V to within a fraction of a millivolt at every input from 8 V to 20 V: 12 V of input changes it by 2 mV.',
    'From 5 mA to 333 mA of load the output falls by 7 mV: 0.02 Ω times the current.',
    'The input current at 333 mA of load is 338 mA: the load current and the 5 mA the regulator takes for itself. The efficiency is Vout / Vin, 49 %, and the regulator dissipates 1.67 W: 130 °C in free air.',
    'At 6.5 V in the output is 4.5 V and at 6 V it is 4 V: the regulator is in dropout, 2 V below its input.',
    'With a 1 Ω load the output is 0 V: the current limit would have held it at 2.2 V, but 17 W takes the junction past 150 °C and the regulator shuts down.',
    'The 7812 on 15 V gives 12.0003 V, which the meter reads as 0.3 mV against the 12.000 V reference.',
  ],
  equations: [
    { label: 'Output', latex: 'V_{out} = V_{nom} + k_L(V_{in} - V_{ref}) - I_{out} R_o' },
    { label: 'Dropout', latex: 'V_{out} \\le V_{in} - V_{dropout}' },
    { label: 'Power', latex: 'P = (V_{in} - V_{out}) I_{out} + V_{in} I_Q' },
    { label: 'Junction temperature', latex: 'T_j = T_a + \\theta_{JA} P' },
    { label: 'Efficiency', latex: '\\eta = V_{out} I_{out} / (V_{in} I_{in})' },
  ],
  analysis: [
    {
      kind: 'p',
      text: 'The third table gives the line and load regulation from your readings and from the closed form, the efficiency of the regulator at 15 Ω and the junction temperature from the power it dissipates. A linear regulator is as efficient as V_out / V_in: with 10 V in and 5 V out, at best a half, and the rest is heat. That heat is why a regulator that carries more than a watt or so in free air needs a heat sink, which this bench does not model: the 1 Ω load would shut it down in free air, and does.',
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'Why is the efficiency of a linear regulator at most V_out / V_in?',
      answer:
        'The same current flows in and out, so the power in is V_in I and the power out V_out I. The difference, (V_in − V_out) I, is heat in the pass element.',
    },
    {
      id: 'q2',
      text: 'What limits the load current of the 7805 in the experiment: the current limit, or the heat?',
      answer:
        'The heat. In free air the junction reaches 150 °C at 1.9 W: 0.4 A from 10 V in. The current limit of 2.2 A is not reached before the regulator shuts down.',
    },
    {
      id: 'q3',
      text: 'The output at 6 V in is 4 V. Why is it not 5 V, when the regulator is made to give 5 V?',
      answer:
        'The pass element needs about 2 V across it to carry the current: with less than 7 V in there is no room for it to regulate, and the output follows the input down.',
    },
  ],
  solution,
};

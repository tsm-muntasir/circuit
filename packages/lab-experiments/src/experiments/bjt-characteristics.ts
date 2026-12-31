import { Sketch } from '../sketch.ts';
import type { Experiment, Step, Task } from '../types.ts';
import { modelIs, psuAt, psuOn, recorded, setPsu, voltageTask, within } from './anaKit.ts';

/** The two supplies of each reading: the one that feeds the base through RB, and the one that feeds the collector through RC. */
const POINTS = [
  { id: 'S1', vbb: 1.6, vcc: 6 },
  { id: 'S2', vbb: 1.6, vcc: 12 },
  { id: 'S3', vbb: 2.6, vcc: 6 },
  { id: 'S4', vbb: 2.6, vcc: 12 },
] as const;
const NPN = { saturationCurrent: 6.7e-15, betaForward: 200, betaReverse: 6 };

const diagram = (() => {
  const s = new Sketch(
    'bjt-characteristics',
    'A transistor with its base and collector on their own supplies',
  );
  s.part('v1', 'dc_voltage', { x: 100, y: 240 }, { voltage: 1.6 }, 90);
  s.part('v2', 'dc_voltage', { x: 520, y: 240 }, { voltage: 12 }, 90);
  s.part('r1', 'resistor', { x: 240, y: 120 }, { resistance: 100000 }, 270);
  s.part('r2', 'resistor', { x: 400, y: 120 }, { resistance: 1000 }, 90);
  s.part('q1', 'bjt_npn', { x: 320, y: 280 }, NPN, 0);
  s.part('g1', 'ground', { x: 100, y: 360 });
  s.part('g2', 'ground', { x: 320, y: 360 });
  s.part('g3', 'ground', { x: 520, y: 360 });
  s.wire(s.t('v1', 'P'), s.t('r1', 'A'), [
    { x: 100, y: 60 },
    { x: 240, y: 60 },
  ]);
  s.wire(s.t('r1', 'B'), s.t('q1', 'B'), [{ x: 240, y: 280 }]);
  s.wire(s.t('v2', 'P'), s.t('r2', 'B'), [
    { x: 520, y: 60 },
    { x: 400, y: 60 },
  ]);
  s.wire(s.t('r2', 'A'), s.t('q1', 'C'), [{ x: 400, y: 200 }]);
  s.wire(s.t('q1', 'E'), s.t('g2', 'G'));
  s.wire(s.t('v1', 'N'), s.t('g1', 'G'));
  s.wire(s.t('v2', 'N'), s.t('g3', 'G'));
  return s.doc;
})();

const at = (vbb: number, vcc: number) => [psuAt('PSU1', vbb), psuAt('PSU2', vcc)];
const bias = (key: string, vbb: string, vcc: string): string =>
  `bjtfixed('${key}',part('Q1','model'),${vbb},part('R1','resistance'),${vcc},part('R2','resistance'))`;

const tasks: Task[] = [
  ...POINTS.flatMap((p) => [
    voltageTask({
      id: `vbe-${p.id}`,
      label: `Base-emitter voltage with the base supply at ${p.vbb} V and the collector supply at ${p.vcc} V`,
      meter: 'DMM1',
      plus: 'Q1.B',
      minus: 'Q1.E',
      expected: bias('vbe', String(p.vbb), String(p.vcc)),
      tolerance: within(0.01, 0.003),
      requires: at(p.vbb, p.vcc),
      setup: `Set PSU1 to ${p.vbb} V and PSU2 to ${p.vcc} V.`,
    }),
    voltageTask({
      id: `vrc-${p.id}`,
      label: `Voltage across RC (collector current times 1 kΩ) with the supplies at ${p.vbb} V and ${p.vcc} V`,
      meter: 'DMM2',
      plus: 'R2.B',
      minus: 'R2.A',
      expected: bias('vrc', String(p.vbb), String(p.vcc)),
      tolerance: within(0.02, 0.005),
      requires: at(p.vbb, p.vcc),
      setup: `Set PSU1 to ${p.vbb} V and PSU2 to ${p.vcc} V.`,
    }),
  ]),
  voltageTask({
    id: 'vbe-sat',
    label:
      'Base-emitter voltage with the base supply at 9 V and the collector supply at 6 V (saturated)',
    meter: 'DMM1',
    plus: 'Q1.B',
    minus: 'Q1.E',
    expected: bias('vbe', '9', '6'),
    tolerance: within(0.01, 0.005),
    requires: at(9, 6),
    setup: 'Set PSU1 to 9 V and PSU2 to 6 V.',
  }),
  voltageTask({
    id: 'vce-sat',
    label:
      'Collector-emitter voltage with the base supply at 9 V and the collector supply at 6 V (saturated)',
    meter: 'DMM3',
    plus: 'Q1.C',
    minus: 'Q1.E',
    expected: bias('vce', '9', '6'),
    tolerance: within(0.1, 0.02),
    requires: at(9, 6),
    setup: 'Set PSU1 to 9 V and PSU2 to 6 V.',
  }),
  voltageTask({
    id: 'vbe-other',
    label:
      'Base-emitter voltage with the BC547, the base supply at 2.6 V and the collector supply at 12 V',
    meter: 'DMM1',
    plus: 'Q1.B',
    minus: 'Q1.E',
    expected: bias('vbe', "part('PSU1','voltage')", "part('PSU2','voltage')"),
    tolerance: within(0.01, 0.003),
    requires: [...at(2.6, 12), modelIs('Q1', 'BC547')],
    setup: 'Change the model of Q1 to BC547, and set PSU1 to 2.6 V and PSU2 to 12 V.',
  }),
  voltageTask({
    id: 'vrc-other',
    label:
      'Voltage across RC with the BC547, the base supply at 2.6 V and the collector supply at 12 V',
    meter: 'DMM2',
    plus: 'R2.B',
    minus: 'R2.A',
    expected: bias('vrc', "part('PSU1','voltage')", "part('PSU2','voltage')"),
    tolerance: within(0.02, 0.005),
    requires: [...at(2.6, 12), modelIs('Q1', 'BC547')],
    setup: 'Change the model of Q1 to BC547, and set PSU1 to 2.6 V and PSU2 to 12 V.',
  }),
];

const steps: Step[] = [
  {
    id: 'place',
    text: 'Push the transistor Q1 (2N3904) into the breadboard at e10 (emitter in column 10, base in 11, collector in 12), RB (100 kΩ) from column 7 to column 11 and RC (1 kΩ) from column 12 to column 16.',
    why: 'RB sets the base current: with a supply of a volt or two and 100 kΩ, the base current is a few microamperes and almost constant, because the voltage across the base-emitter junction hardly changes. RC turns the collector current into a voltage that a meter can read.',
    hint: 'Type e10 for Q1, a7 for RB and a12 for RC in their hole fields. The flat face of the 2N3904 has the emitter on the left.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'partPlaced', ref: 'Q1', on: 'board' },
        { kind: 'partPlaced', ref: 'R1', on: 'board' },
        { kind: 'partPlaced', ref: 'R2', on: 'board' },
        { kind: 'joined', a: 'R1.B', b: 'Q1.B' },
        { kind: 'joined', a: 'R2.A', b: 'Q1.C' },
      ],
    },
  },
  {
    id: 'supplies',
    text: 'Join PSU1 to the base resistor (plus to column 7) and PSU2 to the collector resistor (plus to column 16), and the minus of both to the emitter (column 10). Switch both on.',
    why: 'The two supplies share the emitter, which is the common of both loops: the input loop (base-emitter) and the output loop (collector-emitter).',
    hint: 'Leads from PSU1.POS to b7, PSU2.POS to b16, PSU1.NEG to b10 and PSU2.NEG to c10.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'PSU1.POS', b: 'R1.A' },
        { kind: 'joined', a: 'PSU2.POS', b: 'R2.B' },
        { kind: 'joined', a: 'PSU1.NEG', b: 'Q1.E' },
        { kind: 'joined', a: 'PSU2.NEG', b: 'Q1.E' },
        { kind: 'outputEnabled', instrument: 'PSU1' },
        { kind: 'outputEnabled', instrument: 'PSU2' },
      ],
    },
  },
  {
    id: 'meters',
    text: 'Join DMM1 from the base to the emitter (VΩ to column 11, COM to column 10), DMM2 across RC (VΩ to column 16, COM to column 12) and DMM3 from the collector to the emitter (VΩ to column 12, COM to column 10), all on DC volts.',
    why: 'DMM1 gives the input characteristic, V_BE. The voltage across RC over 1 kΩ is the collector current. DMM3 gives V_CE for the saturated reading.',
    hint: 'Leads from DMM1.VΩ to c11, DMM1.COM to d10, DMM2.VΩ to c16, DMM2.COM to c12, DMM3.VΩ to b12 and DMM3.COM to a10.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'DMM1.VΩ', b: 'Q1.B' },
        { kind: 'joined', a: 'DMM1.COM', b: 'Q1.E' },
        { kind: 'joined', a: 'DMM2.VΩ', b: 'R2.B' },
        { kind: 'joined', a: 'DMM2.COM', b: 'R2.A' },
        { kind: 'joined', a: 'DMM3.VΩ', b: 'Q1.C' },
        { kind: 'joined', a: 'DMM3.COM', b: 'Q1.E' },
        { kind: 'meterMode', instrument: 'DMM1', mode: 'vdc' },
        { kind: 'meterMode', instrument: 'DMM2', mode: 'vdc' },
        { kind: 'meterMode', instrument: 'DMM3', mode: 'vdc' },
      ],
    },
  },
  {
    id: 'active',
    text: 'Set the supplies to the four pairs of the table in turn (PSU1 1.6 V and 2.6 V, PSU2 6 V and 12 V) and read V_BE and the voltage across RC at each.',
    why: 'Two base currents and two collector voltages give two points of the input characteristic and four of the output characteristic: with the base current fixed, the collector current rises only slowly with the collector voltage (the Early effect), and it is the base current times β.',
    done: recorded(POINTS.flatMap((p) => [`vbe-${p.id}`, `vrc-${p.id}`])),
  },
  {
    id: 'saturation',
    text: 'Set PSU1 to 9 V and PSU2 to 6 V, which asks for more collector current than RC can give, and read V_BE and V_CE.',
    why: 'In saturation both junctions conduct, the collector current is set by the supply and RC and not by the base current, and V_CE falls to a tenth of a volt or so.',
    done: recorded(['vbe-sat', 'vce-sat']),
  },
  {
    id: 'other',
    text: 'Change the model of Q1 to BC547, set PSU1 to 2.6 V and PSU2 to 12 V, and read V_BE and the voltage across RC again.',
    why: 'The BC547 has a higher β, so for the same base current it passes twice the collector current: the expected values follow the model you have set.',
    done: recorded(['vbe-other', 'vrc-other']),
  },
];

export const bjtCharacteristics: Experiment = {
  slug: 'bjt-characteristics',
  title: 'Transistor input and output characteristics',
  group: 'electronics',
  level: 3,
  minutes: 55,
  objective:
    'Measure the base-emitter voltage and the collector current of an NPN transistor at two base currents and several collector voltages, find its current gain β and the Early effect from the readings, drive it into saturation, and see how another model changes them. Compare each reading with the Ebers-Moll equations solved for the circuit.',
  theory: [
    {
      kind: 'p',
      text: 'The input characteristic is that of a diode: I_B = I_S e^{V_BE/V_T} / β, so V_BE = V_T ln(β I_B / I_S), which is 0.6 to 0.7 V and rises by 60 mV for each tenfold rise of I_B. In the active region the collector current is I_C = β I_B (1 + V_CE / V_A), with the Early voltage V_A = 100 V in the model, which gives the output characteristic its small upward slope. In saturation V_CE falls to a tenth of a volt or less and I_C stops following I_B.',
    },
    {
      kind: 'math',
      latex:
        'V_{BE} = V_T \\ln\\left(\\dfrac{\\beta I_B}{I_S}\\right), \\quad I_C = \\beta I_B\\left(1 + \\dfrac{V_{CE}}{V_A}\\right), \\quad \\beta_{dc} = \\dfrac{I_C}{I_B}, \\quad I_B = \\dfrac{V_{BB} - V_{BE}}{R_B}',
    },
    {
      kind: 'p',
      text: 'The circuit has two loops that depend on each other through the transistor, so the closed form solves them together: the base current from the input loop and V_BE, the collector current from the output loop, and V_CE from both. It uses the full transport equations, including the base-collector junction, so that the saturated reading is checked as well.',
    },
  ],
  requires: {
    parts: ['Transistor 2N3904 (and BC547)', 'Resistor 100 kΩ', 'Resistor 1 kΩ'],
    instruments: ['DC power supply (2)', 'Multimeter (3)'],
  },
  diagram,
  reference: 'topology',
  bench: { V1: 'PSU1', V2: 'PSU2' },
  start: [
    { do: 'instrument', type: 'psu', ref: 'PSU1' },
    { do: 'instrument', type: 'psu', ref: 'PSU2' },
    { do: 'instrument', type: 'dmm', ref: 'DMM1' },
    { do: 'instrument', type: 'dmm', ref: 'DMM2' },
    { do: 'instrument', type: 'dmm', ref: 'DMM3' },
    { do: 'part', type: 'resistor', ref: 'R1', x: -300, y: 130, set: { resistance: 100000 } },
    { do: 'part', type: 'resistor', ref: 'R2', x: -250, y: 130, set: { resistance: 1000 } },
    { do: 'part', type: 'transistor-npn', ref: 'Q1', x: -200, y: 130, set: { model: '2N3904' } },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'Input characteristic',
      columns: [
        { id: 'vbb', label: 'Base supply', unit: 'V' },
        { id: 'vbe', label: 'V_BE', unit: 'V' },
        { id: 'ib', label: 'I_B = (V_BB − V_BE) / R_B', unit: 'A' },
        { id: 've', label: 'V_BE expected', unit: 'V' },
      ],
      rows: POINTS.filter((p) => p.vcc === 12).map((p) => ({
        label: `${p.vbb} V`,
        cells: {
          vbb: { kind: 'text', text: String(p.vbb) },
          vbe: { kind: 'task', task: `vbe-${p.id}` },
          ib: {
            kind: 'formula',
            formula: `(${p.vbb} - vbe) / part('R1','resistance')`,
            unit: 'A',
            digits: 4,
          },
          ve: { kind: 'expected', task: `vbe-${p.id}` },
        },
      })),
    },
    {
      title: 'Output characteristic and current gain',
      columns: [
        { id: 'vcc', label: 'Collector supply', unit: 'V' },
        { id: 'ib', label: 'I_B', unit: 'A' },
        { id: 'ic', label: 'I_C = V(RC) / RC', unit: 'A' },
        { id: 'vce', label: 'V_CE = V_CC − V(RC)', unit: 'V' },
        { id: 'beta', label: 'β = I_C / I_B', unit: '' },
      ],
      rows: POINTS.map((p) => ({
        label: `${p.vbb} V, ${p.vcc} V`,
        cells: {
          vcc: { kind: 'text', text: String(p.vcc) },
          ib: {
            kind: 'formula',
            formula: `(${p.vbb} - t('vbe-${p.id}')) / part('R1','resistance')`,
            unit: 'A',
            digits: 4,
          },
          ic: {
            kind: 'formula',
            formula: `t('vrc-${p.id}') / part('R2','resistance')`,
            unit: 'A',
            digits: 4,
          },
          vce: { kind: 'formula', formula: `${p.vcc} - t('vrc-${p.id}')`, unit: 'V', digits: 3 },
          beta: {
            kind: 'formula',
            formula: `(t('vrc-${p.id}') / part('R2','resistance')) / ((${p.vbb} - t('vbe-${p.id}')) / part('R1','resistance'))`,
            unit: '',
            digits: 3,
          },
        },
      })),
    },
    {
      title: 'The Early effect and saturation',
      columns: [
        { id: 'ratio', label: 'I_C at 12 V over I_C at 6 V, base current 1', unit: '' },
        { id: 'ratioe', label: 'Expected', unit: '' },
        { id: 'sat', label: 'V_CE in saturation', unit: 'V' },
        { id: 'sate', label: 'Expected', unit: 'V' },
      ],
      rows: [
        {
          label: 'Readings',
          cells: {
            ratio: { kind: 'formula', formula: "t('vrc-S2') / t('vrc-S1')", unit: '', digits: 4 },
            ratioe: { kind: 'formula', formula: "e('vrc-S2') / e('vrc-S1')", unit: '', digits: 4 },
            sat: { kind: 'task', task: 'vce-sat' },
            sate: { kind: 'expected', task: 'vce-sat' },
          },
        },
      ],
    },
  ],
  expectedObservations: [
    'V_BE is 0.6 V at about 10 µA and 0.62 V at 20 µA: 60 mV for a factor of 10, so 18 mV for a factor of 2.',
    'With the base supply at 1.6 V the base current is 10 µA and the collector current about 2 mA, β = 200; at 2.6 V it is 20 µA and about 4 mA.',
    'The collector current at 12 V is a little higher than at 6 V for the same base current: the Early effect, 6 to 7 percent for 6 V more.',
    'Saturated, with 82 µA asking for 16 mA through 1 kΩ from 6 V, V_CE is 0.1 V and the collector current is (6 − 0.1) / 1 kΩ = 5.9 mA.',
    'The BC547, with its β near 400, takes about 8 mA for the same base current.',
  ],
  equations: [
    { label: 'Input characteristic', latex: 'V_{BE} = V_T \\ln(\\beta I_B / I_S)' },
    { label: 'Output characteristic, active', latex: 'I_C = \\beta I_B(1 + V_{CE}/V_A)' },
    { label: 'Base loop', latex: 'I_B = (V_{BB} - V_{BE}) / R_B' },
    { label: 'Collector loop', latex: 'V_{CE} = V_{CC} - I_C R_C' },
    {
      label: 'Saturation',
      latex: 'V_{CE(sat)} \\approx 0.1\\ \\text{V}, \\quad I_C \\approx (V_{CC} - V_{CE(sat)})/R_C',
    },
  ],
  analysis: [
    {
      kind: 'p',
      text: 'The first table gives the base current from the voltage across R_B and V_BE. The second divides the collector current by it: β is the same at the two collector voltages to within the Early effect, and the same at 10 µA and 20 µA to within a few percent. Plot I_C against V_CE for the two base currents: the two lines are nearly horizontal and the upper is twice the lower.',
    },
    {
      kind: 'p',
      text: 'Change RC, RB or the supplies and read again. The saturated reading is the one that shows the transistor is no longer a current amplifier: ten times the base current gives no more collector current.',
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'The base current is set by a resistor and a supply. Why is it nearly the same at two collector voltages?',
      answer:
        'V_BE changes by only a few millivolts, so (V_BB − V_BE) / R_B is the same. The base is fed from a source that is almost a constant-current one.',
    },
    {
      id: 'q2',
      text: 'What does the slope of the output characteristic tell you about the transistor?',
      answer:
        'Its output resistance r_o = (V_A + V_CE) / I_C: 100 V over 2 mA is 50 kΩ. A real transistor has such a slope because the collector voltage widens the depletion layer and narrows the base.',
    },
    {
      id: 'q3',
      text: 'When the collector supply is 6 V and the base current 82 µA, why is the collector current not 82 µA × 200?',
      answer:
        'It would be 16 mA, which needs 16 V across a 1 kΩ resistor. With 6 V the transistor saturates, V_CE falls to 0.1 V, and the current is what the resistor allows.',
    },
  ],
  solution: [
    { do: 'seat', ref: 'Q1', at: 'e10' },
    { do: 'seat', ref: 'R1', at: 'a7' },
    { do: 'seat', ref: 'R2', at: 'a12' },
    { do: 'lead', from: 'PSU1.POS', to: 'b7' },
    { do: 'lead', from: 'PSU2.POS', to: 'b16' },
    { do: 'lead', from: 'PSU1.NEG', to: 'b10' },
    { do: 'lead', from: 'PSU2.NEG', to: 'c10' },
    ...psuOn('PSU1'),
    ...psuOn('PSU2'),
    { do: 'lead', from: 'DMM1.VΩ', to: 'c11' },
    { do: 'lead', from: 'DMM1.COM', to: 'd10' },
    { do: 'set', ref: 'DMM1', key: 'mode', value: 'vdc' },
    { do: 'lead', from: 'DMM2.VΩ', to: 'c16' },
    { do: 'lead', from: 'DMM2.COM', to: 'c12' },
    { do: 'set', ref: 'DMM2', key: 'mode', value: 'vdc' },
    { do: 'lead', from: 'DMM3.VΩ', to: 'b12' },
    { do: 'lead', from: 'DMM3.COM', to: 'a10' },
    { do: 'set', ref: 'DMM3', key: 'mode', value: 'vdc' },
    ...POINTS.flatMap((p) => [
      setPsu('PSU1', p.vbb),
      setPsu('PSU2', p.vcc),
      { do: 'record', task: `vbe-${p.id}` } as const,
      { do: 'record', task: `vrc-${p.id}` } as const,
    ]),
    setPsu('PSU1', 9),
    setPsu('PSU2', 6),
    { do: 'record', task: 'vbe-sat' },
    { do: 'record', task: 'vce-sat' },
    { do: 'set', ref: 'Q1', key: 'model', value: 'BC547' },
    setPsu('PSU1', 2.6),
    setPsu('PSU2', 12),
    { do: 'record', task: 'vbe-other' },
    { do: 'record', task: 'vrc-other' },
  ],
};

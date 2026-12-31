import { Sketch } from '../sketch.ts';
import type { Check, Experiment, SolutionStep, Step, Task } from '../types.ts';
import { GEN, SCOPE, transferTask } from './acKit.ts';
import { acChecks, acSettings } from './opampKit.ts';
import { psuAt, psuOn, recorded, setPsu, voltageTask, within } from './anaKit.ts';

const NPN = { saturationCurrent: 6.7e-15, betaForward: 200, betaReverse: 6 };

/** The 2N3904 amplifier with divider bias, an emitter resistor with a bypass capacitor, coupling capacitors and a load. */
const diagram = (() => {
  const s = new Sketch('ce-amplifier', 'A common-emitter amplifier with divider bias');
  s.part('v1', 'dc_voltage', { x: 60, y: 200 }, { voltage: 12 }, 90);
  s.part('v2', 'ac_voltage', { x: 140, y: 320 }, { amplitude: 0.002, frequency: 10000 }, 90);
  s.part('r1', 'resistor', { x: 320, y: 140 }, { resistance: 47000 }, 270);
  s.part('r2', 'resistor', { x: 320, y: 300 }, { resistance: 10000 }, 90);
  s.part('r3', 'resistor', { x: 480, y: 100 }, { resistance: 2200 }, 270);
  s.part('r4', 'resistor', { x: 480, y: 320 }, { resistance: 470 }, 90);
  s.part('r5', 'resistor', { x: 680, y: 200 }, { resistance: 10000 }, 90);
  s.part('c1', 'capacitor', { x: 220, y: 220 }, { capacitance: 1e-5 }, 180);
  s.part('c2', 'capacitor', { x: 560, y: 160 }, { capacitance: 1e-5 }, 0);
  s.part('c3', 'capacitor', { x: 560, y: 320 }, { capacitance: 1e-4 }, 90);
  s.part('q1', 'bjt_npn', { x: 440, y: 220 }, NPN, 0);
  s.part('g1', 'ground', { x: 60, y: 280 });
  s.part('g2', 'ground', { x: 140, y: 400 });
  s.part('g3', 'ground', { x: 320, y: 380 });
  s.part('g4', 'ground', { x: 480, y: 400 });
  s.part('g5', 'ground', { x: 560, y: 400 });
  s.part('g6', 'ground', { x: 680, y: 280 });
  const rail1 = s.junction('rail1', { x: 320, y: 60 });
  const rail2 = s.junction('rail2', { x: 480, y: 60 });
  const base = s.junction('base', { x: 320, y: 220 });
  const coll = s.junction('coll', { x: 480, y: 160 });
  s.wire(s.t('v1', 'P'), rail1, [{ x: 60, y: 60 }]);
  s.wire(s.t('v1', 'N'), s.t('g1', 'G'));
  s.wire(rail1, rail2);
  s.wire(s.t('r1', 'B'), rail1);
  s.wire(s.t('r1', 'A'), base);
  s.wire(base, s.t('r2', 'A'));
  s.wire(s.t('r2', 'B'), s.t('g3', 'G'));
  s.wire(s.t('c1', 'A'), base);
  s.wire(base, s.t('q1', 'B'));
  s.wire(s.t('c1', 'B'), s.t('v2', 'P'), [{ x: 180, y: 280 }]);
  s.wire(s.t('v2', 'N'), s.t('g2', 'G'));
  s.wire(s.t('r3', 'B'), rail2);
  s.wire(s.t('r3', 'A'), coll);
  s.wire(coll, s.t('q1', 'C'));
  s.wire(coll, s.t('c2', 'A'));
  s.wire(s.t('c2', 'B'), s.t('r5', 'A'), [{ x: 680, y: 160 }]);
  s.wire(s.t('r5', 'B'), s.t('g6', 'G'));
  s.wire(s.t('q1', 'E'), s.t('r4', 'A'));
  s.wire(s.t('q1', 'E'), s.t('c3', 'A'), [{ x: 560, y: 260 }]);
  s.wire(s.t('r4', 'B'), s.t('g4', 'G'));
  s.wire(s.t('c3', 'B'), s.t('g5', 'G'));
  return s.doc;
})();

const VCC = "part('PSU1','voltage')";
const R = (n: number): string => `part('R${n}','resistance')`;
const MODEL = "part('Q1','model')";
const BIAS = (key: string): string =>
  `bias('${key}',${MODEL},${VCC},${R(1)},${R(2)},${R(3)},${R(4)})`;
const GAIN = (key: 'gainz' | 'phasez', bypassed: boolean): string =>
  `ce('${key}',${MODEL},${VCC},${R(1)},${R(2)},${R(3)},${R(4)},${R(5)},0,${bypassed ? "part('C3','capacitance')" : '0'},part('FG1','frequency'))`;

const BYPASSED: Check = { kind: 'joined', a: 'C3.+', b: 'R4.A' };
const UNBYPASSED: Check = { kind: 'notJoined', a: 'C3.+', b: 'R4.A' };
const GROUND = 'R2.B';

const dc = (id: string, label: string, meter: string, at: string, key: string): Task =>
  voltageTask({
    id,
    label,
    meter,
    plus: at,
    minus: GROUND,
    expected: BIAS(key),
    tolerance: within(0.03, 0.02),
    requires: [psuAt('PSU1', 12)],
    setup: 'Set PSU1 to 12 V and switch the generator off.',
  });

const ac = (
  id: string,
  label: string,
  quantity: 'gain' | 'phase',
  f: number,
  amplitude: number,
  bypassed: boolean,
  tolerance: Task['tolerance'],
): Task =>
  transferTask({
    id,
    label,
    quantity,
    input: 'Q1.B',
    output: 'R5.A',
    ground: GROUND,
    expected: GAIN(quantity === 'gain' ? 'gainz' : 'phasez', bypassed),
    tolerance,
    requires: [...acChecks(f, amplitude), bypassed ? BYPASSED : UNBYPASSED],
    setup: `Set the generator to a sine of ${amplitude * 1000} mV at ${f} Hz and the time base to show two periods or more${bypassed ? '' : ', with the bypass capacitor C3 taken off the emitter'}.`,
  });

const tasks: Task[] = [
  dc('vb', 'Voltage at the base', 'DMM1', 'Q1.B', 'vb'),
  dc('ve', 'Voltage at the emitter', 'DMM2', 'Q1.E', 've'),
  dc('vc', 'Voltage at the collector', 'DMM3', 'Q1.C', 'vc'),
  ac(
    'gain-10k',
    'Gain from the base to the load at 10 kHz, emitter bypassed',
    'gain',
    10000,
    0.002,
    true,
    within(0.05),
  ),
  ac(
    'phase-10k',
    'Phase of the output against the base at 10 kHz, emitter bypassed',
    'phase',
    10000,
    0.002,
    true,
    { absolute: 5 },
  ),
  ac('gain-1k', 'Gain at 1 kHz, emitter bypassed', 'gain', 1000, 0.002, true, within(0.05)),
  ac(
    'gain-sw',
    'Gain at 10 kHz with the bypass capacitor taken off',
    'gain',
    10000,
    0.05,
    false,
    within(0.05),
  ),
  ac(
    'phase-sw',
    'Phase at 10 kHz with the bypass capacitor taken off',
    'phase',
    10000,
    0.05,
    false,
    { absolute: 5 },
  ),
];

const steps: Step[] = [
  {
    id: 'supply',
    text: 'Join the plus of PSU1 to the top of R1 (the 47 kΩ) and R1’s top to the top of R3 (2.2 kΩ), and set the supply to 12 V. Join PSU1’s minus, with every other return in the circuit, to the bottom of R2 (10 kΩ). Do not switch the output on yet.',
    why: 'R1 and R2 form a divider that holds the base at about 2 V whatever the transistor’s gain, which is what makes this bias stable. R3 is the collector load.',
    hint: 'Leads from PSU1.POS to R1.B, R1.B to R3.B, and PSU1.NEG to R2.B. Every ground in the circuit goes to R2.B: the more leads on one point, the easier the circuit is to read.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'PSU1.POS', b: 'R1.B' },
        { kind: 'joined', a: 'R1.B', b: 'R3.B' },
        { kind: 'joined', a: 'PSU1.NEG', b: 'R2.B' },
      ],
    },
  },
  {
    id: 'transistor',
    text: 'Join the base of Q1 (2N3904) to R1’s lower end and R2’s upper end, the collector to R3’s lower end, and the emitter to R4 (470 Ω). Join R4’s other end to the common.',
    why: 'The emitter resistor makes the bias stable against temperature and the gain of the transistor: if the collector current rises, the voltage across R4 rises and takes the base-emitter voltage down.',
    hint: 'Leads from R1.A to Q1.B, R2.A to Q1.B, R3.A to Q1.C, Q1.E to R4.A and R4.B to R2.B.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'R1.A', b: 'Q1.B' },
        { kind: 'joined', a: 'R2.A', b: 'Q1.B' },
        { kind: 'joined', a: 'R3.A', b: 'Q1.C' },
        { kind: 'joined', a: 'Q1.E', b: 'R4.A' },
        { kind: 'joined', a: 'R4.B', b: 'R2.B' },
      ],
    },
  },
  {
    id: 'couple',
    text: 'Join the electrolytic capacitors: C1 (10 µF) from the generator to the base, with its plus on the base; C2 (10 µF) from the collector to the load R5 (10 kΩ), plus on the collector; and R5’s other end to the common. Join the generator’s return to the common.',
    why: 'A coupling capacitor passes the signal and blocks the DC, so that the generator and the load do not upset the bias. An electrolytic capacitor has a plus and a minus: the plus goes to the side that has the higher DC voltage.',
    hint: 'Leads from FG1.OUT to C1.-, C1.+ to Q1.B, Q1.C to C2.+, C2.- to R5.A, R5.B to R2.B and FG1.GND to R2.B.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'FG1.OUT', b: 'C1.-' },
        { kind: 'joined', a: 'C1.+', b: 'Q1.B' },
        { kind: 'joined', a: 'C2.+', b: 'Q1.C' },
        { kind: 'joined', a: 'C2.-', b: 'R5.A' },
        { kind: 'joined', a: 'R5.B', b: 'R2.B' },
        { kind: 'joined', a: 'FG1.GND', b: 'R2.B' },
      ],
    },
  },
  {
    id: 'bypass',
    text: 'Join C3 (100 µF, plus to the emitter) across R4. Join the multimeters, all on DC volts and all with their COM at R2’s lower end: DMM1 to the base, DMM2 to the emitter, DMM3 to the collector. Join channel 1 of the scope to the base and channel 2 to R5’s upper end, their clips to the common, and switch channel 2 on.',
    why: 'C3 holds the emitter at the signal ground, so the signal sees the emitter resistor as nothing and the gain is as high as the transistor can give. At DC it is open, so the bias is not changed.',
    hint: 'Leads from C3.+ to R4.A and C3.- to R2.B; DMM1.VΩ to Q1.B, DMM2.VΩ to Q1.E, DMM3.VΩ to Q1.C and their COM to R2.B; OSC1.CH1 to Q1.B, OSC1.CH2 to R5.A, OSC1.CH1G and OSC1.CH2G to R2.B.',
    done: {
      kind: 'all',
      checks: [
        { kind: 'joined', a: 'C3.-', b: 'R2.B' },
        { kind: 'joined', a: 'DMM1.VΩ', b: 'Q1.B' },
        { kind: 'joined', a: 'DMM2.VΩ', b: 'Q1.E' },
        { kind: 'joined', a: 'DMM3.VΩ', b: 'Q1.C' },
        { kind: 'joined', a: 'DMM1.COM', b: 'R2.B' },
        { kind: 'joined', a: 'DMM2.COM', b: 'R2.B' },
        { kind: 'joined', a: 'DMM3.COM', b: 'R2.B' },
        { kind: 'meterMode', instrument: 'DMM1', mode: 'vdc' },
        { kind: 'meterMode', instrument: 'DMM2', mode: 'vdc' },
        { kind: 'meterMode', instrument: 'DMM3', mode: 'vdc' },
        { kind: 'joined', a: 'OSC1.CH1', b: 'Q1.B' },
        { kind: 'joined', a: 'OSC1.CH2', b: 'R5.A' },
        { kind: 'joined', a: 'OSC1.CH1G', b: 'R2.B' },
        { kind: 'joined', a: 'OSC1.CH2G', b: 'R2.B' },
        { kind: 'settingIs', instrument: SCOPE, key: 'ch2On', value: true },
      ],
    },
  },
  {
    id: 'dc',
    text: 'Switch PSU1 on at 12 V and read the voltage at the base, the emitter and the collector.',
    why: 'The base is held by the divider at about 2 V, the emitter is one diode drop (0.65 to 0.7 V) below it, and the emitter current is the emitter voltage over 470 Ω, about 2.8 mA. The collector is the supply less 2.8 mA across R3, about 6 V. These three voltages are the Q-point: where the transistor sits with no signal.',
    done: recorded(['vb', 've', 'vc']),
  },
  {
    id: 'gain',
    text: 'Switch the generator on, a sine of 2 mV at 10 kHz and the time base to 100 µs, and read the gain and the phase from the base to the load. Then 1 kHz and 1 ms, and read the gain again.',
    why: 'The gain is g_m (R3 ‖ R5 ‖ r_o): the transconductance g_m = I_C / V_T times the load the collector sees, and the output is inverted. At 1 kHz the 100 µF capacitor has an impedance of 1.6 Ω. It adds to the 9 Ω of the transistor’s own emitter resistance 1 / g_m at a right angle, so the gain falls by only 1.3 % and the phase moves 9° from 180°.',
    done: recorded(['gain-10k', 'phase-10k', 'gain-1k']),
  },
  {
    id: 'unbypassed',
    text: 'Take C3 off the emitter (remove its plus lead from R4.A). Set the generator to 50 mV at 10 kHz and read the gain and the phase. Then put C3 back.',
    why: 'Without the bypass, R4 is in the emitter and the gain falls to about R3 ‖ R5 over R4 plus 1 / g_m, near 3.7: the gain depends on resistors, not on the transistor, at the cost of almost all of it.',
    done: recorded(['gain-sw', 'phase-sw']),
  },
];

const solution: SolutionStep[] = [
  { do: 'lead', from: 'PSU1.POS', to: 'R1.B' },
  { do: 'lead', from: 'R1.B', to: 'R3.B' },
  { do: 'lead', from: 'PSU1.NEG', to: 'R2.B' },
  { do: 'lead', from: 'R1.A', to: 'Q1.B' },
  { do: 'lead', from: 'R2.A', to: 'Q1.B' },
  { do: 'lead', from: 'R3.A', to: 'Q1.C' },
  { do: 'lead', from: 'Q1.E', to: 'R4.A' },
  { do: 'lead', from: 'R4.B', to: 'R2.B' },
  { do: 'lead', from: `${GEN}.OUT`, to: 'C1.-' },
  { do: 'lead', from: 'C1.+', to: 'Q1.B' },
  { do: 'lead', from: 'C2.+', to: 'Q1.C' },
  { do: 'lead', from: 'C2.-', to: 'R5.A' },
  { do: 'lead', from: 'R5.B', to: 'R2.B' },
  { do: 'lead', from: `${GEN}.GND`, to: 'R2.B' },
  { do: 'lead', from: 'C3.+', to: 'R4.A' },
  { do: 'lead', from: 'C3.-', to: 'R2.B' },
  { do: 'lead', from: 'DMM1.VΩ', to: 'Q1.B' },
  { do: 'lead', from: 'DMM2.VΩ', to: 'Q1.E' },
  { do: 'lead', from: 'DMM3.VΩ', to: 'Q1.C' },
  { do: 'lead', from: 'DMM1.COM', to: 'R2.B' },
  { do: 'lead', from: 'DMM2.COM', to: 'R2.B' },
  { do: 'lead', from: 'DMM3.COM', to: 'R2.B' },
  { do: 'set', ref: 'DMM1', key: 'mode', value: 'vdc' },
  { do: 'set', ref: 'DMM2', key: 'mode', value: 'vdc' },
  { do: 'set', ref: 'DMM3', key: 'mode', value: 'vdc' },
  { do: 'lead', from: `${SCOPE}.CH1`, to: 'Q1.B' },
  { do: 'lead', from: `${SCOPE}.CH2`, to: 'R5.A' },
  { do: 'lead', from: `${SCOPE}.CH1G`, to: 'R2.B' },
  { do: 'lead', from: `${SCOPE}.CH2G`, to: 'R2.B' },
  { do: 'set', ref: SCOPE, key: 'ch2On', value: true },
  ...psuOn('PSU1'),
  setPsu('PSU1', 12),
  { do: 'record', task: 'vb' },
  { do: 'record', task: 've' },
  { do: 'record', task: 'vc' },
  ...acSettings(10000, 0.002),
  { do: 'record', task: 'gain-10k' },
  { do: 'record', task: 'phase-10k' },
  ...acSettings(1000, 0.002),
  { do: 'record', task: 'gain-1k' },
  { do: 'unlead', from: 'C3.+', to: 'R4.A' },
  ...acSettings(10000, 0.05),
  { do: 'record', task: 'gain-sw' },
  { do: 'record', task: 'phase-sw' },
  { do: 'lead', from: 'C3.+', to: 'R4.A' },
];

export const ceAmplifier: Experiment = {
  slug: 'ce-amplifier',
  title: 'Common-emitter amplifier: bias, load line and gain',
  group: 'electronics',
  level: 3,
  minutes: 75,
  objective:
    'Build a common-emitter amplifier with divider bias on a 2N3904, measure its Q-point, place it on the DC load line, and measure its voltage gain and phase at 10 kHz and 1 kHz with the emitter bypassed and at 10 kHz without the bypass. Compare each reading with the bias equations and the hybrid-pi small-signal gain.',
  theory: [
    {
      kind: 'p',
      text: 'The divider R1, R2 sets the base voltage; the base-emitter junction takes about 0.65 V, so the emitter voltage and with it the emitter current are set by R4, and the collector current is nearly the same: I_C ≈ (V_B − V_BE) / R_4. The collector voltage V_C = V_CC − I_C R_3 and V_CE = V_C − V_E fix the Q-point on the DC load line, V_CE = V_CC − I_C (R_3 + R_4), which runs from V_CC at cutoff to V_CC / (R_3 + R_4) at saturation.',
    },
    {
      kind: 'math',
      latex:
        'V_{th} = V_{CC}\\dfrac{R_2}{R_1 + R_2},\\ R_{th} = R_1 \\| R_2, \\quad I_C \\approx \\dfrac{V_{th} - V_{BE}}{R_4 + R_{th}/\\beta}, \\quad V_{CE} = V_{CC} - I_C (R_3 + R_4)',
    },
    {
      kind: 'p',
      text: 'For a small signal the transistor is a current source g_m v_π with g_m = I_C / V_T and an input resistance r_π = β / g_m. With the emitter bypassed the gain is −g_m (R_3 ‖ R_5 ‖ r_o), where r_o = (V_A + V_CE) / I_C is the Early resistance. Without the bypass the emitter resistor takes part: A_v = −β R_L′ / (r_π + (β + 1) R_4), close to −R_L′ / R_4 when R_4 is large against 1 / g_m. The closed form of this experiment solves the collector and emitter nodes with the parallel of R4 and the capacitor C3 at the frequency of the reading.',
    },
    {
      kind: 'math',
      latex:
        'A_v = -g_m (R_3 \\| R_5 \\| r_o), \\quad g_m = \\dfrac{I_C}{V_T}, \\quad r_\\pi = \\dfrac{\\beta}{g_m}, \\quad A_i = A_v \\dfrac{R_{in}}{R_L}',
    },
  ],
  requires: {
    parts: [
      'Transistor 2N3904',
      'Resistor 47 kΩ',
      'Resistor 10 kΩ (2)',
      'Resistor 2.2 kΩ',
      'Resistor 470 Ω',
      'Electrolytic capacitor 10 µF (2)',
      'Electrolytic capacitor 100 µF',
    ],
    instruments: ['DC power supply', 'Multimeter (3)', 'Function generator', 'Oscilloscope'],
  },
  diagram,
  reference: 'topology',
  bench: { V1: 'PSU1', V2: GEN },
  names: {
    'C1.A': 'C1.+',
    'C1.B': 'C1.-',
    'C2.A': 'C2.+',
    'C2.B': 'C2.-',
    'C3.A': 'C3.+',
    'C3.B': 'C3.-',
  },
  start: [
    { do: 'instrument', type: 'psu', ref: 'PSU1' },
    { do: 'instrument', type: 'dmm', ref: 'DMM1' },
    { do: 'instrument', type: 'dmm', ref: 'DMM2' },
    { do: 'instrument', type: 'dmm', ref: 'DMM3' },
    { do: 'instrument', type: 'fgen', ref: GEN },
    { do: 'instrument', type: 'scope', ref: SCOPE },
    { do: 'part', type: 'resistor', ref: 'R1', x: -330, y: 130, set: { resistance: 47000 } },
    { do: 'part', type: 'resistor', ref: 'R2', x: -280, y: 130, set: { resistance: 10000 } },
    { do: 'part', type: 'resistor', ref: 'R3', x: -230, y: 130, set: { resistance: 2200 } },
    { do: 'part', type: 'resistor', ref: 'R4', x: -180, y: 130, set: { resistance: 470 } },
    { do: 'part', type: 'resistor', ref: 'R5', x: -130, y: 130, set: { resistance: 10000 } },
    {
      do: 'part',
      type: 'capacitor-electrolytic',
      ref: 'C1',
      x: -330,
      y: 230,
      set: { capacitance: 1e-5, voltageRating: 25 },
    },
    {
      do: 'part',
      type: 'capacitor-electrolytic',
      ref: 'C2',
      x: -280,
      y: 230,
      set: { capacitance: 1e-5, voltageRating: 25 },
    },
    {
      do: 'part',
      type: 'capacitor-electrolytic',
      ref: 'C3',
      x: -230,
      y: 230,
      set: { capacitance: 1e-4, voltageRating: 25 },
    },
    { do: 'part', type: 'transistor-npn', ref: 'Q1', x: -180, y: 230, set: { model: '2N3904' } },
  ],
  steps,
  tasks,
  tables: [
    {
      title: 'The Q-point and the DC load line',
      columns: [
        { id: 'vb', label: 'V_B', unit: 'V' },
        { id: 've', label: 'V_E', unit: 'V' },
        { id: 'vc', label: 'V_C', unit: 'V' },
        { id: 'ic', label: 'I_C = V_E / R4', unit: 'A' },
        { id: 'vce', label: 'V_CE = V_C − V_E', unit: 'V' },
      ],
      rows: [
        {
          label: 'Measured',
          cells: {
            vb: { kind: 'task', task: 'vb' },
            ve: { kind: 'task', task: 've' },
            vc: { kind: 'task', task: 'vc' },
            ic: { kind: 'formula', formula: `t('ve') / ${R(4)}`, unit: 'A', digits: 3 },
            vce: { kind: 'formula', formula: "t('vc') - t('ve')", unit: 'V', digits: 3 },
          },
        },
        {
          label: 'Expected',
          cells: {
            vb: { kind: 'expected', task: 'vb' },
            ve: { kind: 'expected', task: 've' },
            vc: { kind: 'expected', task: 'vc' },
            ic: { kind: 'formula', formula: `e('ve') / ${R(4)}`, unit: 'A', digits: 3 },
            vce: { kind: 'formula', formula: "e('vc') - e('ve')", unit: 'V', digits: 3 },
          },
        },
      ],
    },
    {
      title: 'The ends of the DC load line',
      columns: [
        { id: 'isat', label: 'I_C at saturation, V_CC / (R3 + R4)', unit: 'A' },
        { id: 'vcut', label: 'V_CE at cutoff, V_CC', unit: 'V' },
        { id: 'frac', label: 'Where the Q-point is: V_CE / V_CC' },
      ],
      rows: [
        {
          label: 'Load line',
          cells: {
            isat: {
              kind: 'formula',
              formula: `${VCC} / (${R(3)} + ${R(4)})`,
              unit: 'A',
              digits: 3,
            },
            vcut: { kind: 'formula', formula: VCC, unit: 'V', digits: 3 },
            frac: { kind: 'formula', formula: `(t('vc') - t('ve')) / ${VCC}`, unit: '', digits: 3 },
          },
        },
      ],
    },
    {
      title: 'Voltage gain and current gain',
      columns: [
        { id: 'a10', label: 'Gain at 10 kHz, bypassed' },
        { id: 'p10', label: 'Phase at 10 kHz', unit: '°' },
        { id: 'a1', label: 'Gain at 1 kHz, bypassed' },
        { id: 'asw', label: 'Gain at 10 kHz, unbypassed' },
        { id: 'ai', label: 'Current gain, A_v R_in / R5' },
      ],
      rows: [
        {
          label: 'Measured',
          cells: {
            a10: { kind: 'task', task: 'gain-10k' },
            p10: { kind: 'task', task: 'phase-10k' },
            a1: { kind: 'task', task: 'gain-1k' },
            asw: { kind: 'task', task: 'gain-sw' },
            ai: {
              kind: 'formula',
              formula: `t('gain-10k') * ce('rin',${MODEL},${VCC},${R(1)},${R(2)},${R(3)},${R(4)},${R(5)}) / ${R(5)}`,
              unit: '',
              digits: 3,
            },
          },
        },
        {
          label: 'Expected',
          cells: {
            a10: { kind: 'expected', task: 'gain-10k' },
            p10: { kind: 'expected', task: 'phase-10k' },
            a1: { kind: 'expected', task: 'gain-1k' },
            asw: { kind: 'expected', task: 'gain-sw' },
            ai: {
              kind: 'formula',
              formula: `e('gain-10k') * ce('rin',${MODEL},${VCC},${R(1)},${R(2)},${R(3)},${R(4)},${R(5)}) / ${R(5)}`,
              unit: '',
              digits: 3,
            },
          },
        },
      ],
    },
  ],
  expectedObservations: [
    'The base is at about 2 V, the emitter 0.7 V below it, and the collector about 6 V, so the transistor sits in the active region with V_CE of about 4.7 V.',
    'With the emitter bypassed the output is inverted (a phase of 180°) and the gain at 10 kHz is about 180.',
    'At 1 kHz the gain is about 1.3 % lower and the phase 9° short of 180°: the bypass capacitor’s 1.6 Ω adds to the emitter’s own 9 Ω.',
    'With the bypass off the gain falls to about 3.7 and does not change much with the transistor.',
  ],
  equations: [
    { label: 'Divider bias', latex: 'V_{th} = V_{CC} R_2/(R_1 + R_2)' },
    { label: 'DC load line', latex: 'V_{CE} = V_{CC} - I_C (R_3 + R_4)' },
    { label: 'Transconductance', latex: 'g_m = I_C/V_T' },
    { label: 'Gain, bypassed', latex: 'A_v = -g_m (R_3 \\| R_5 \\| r_o)' },
    { label: 'Gain, unbypassed', latex: "A_v = -\\beta R_L'/(r_\\pi + (\\beta + 1) R_4)" },
  ],
  analysis: [
    {
      kind: 'p',
      text: 'The first table puts the Q-point (V_CE, I_C) on the load line: with V_CE about 4.7 V in a supply of 12 V the transistor can swing about 4 V down towards saturation and 7 V up towards cutoff before the output clips. Change R1 and watch the Q-point move towards saturation (R1 smaller) or cutoff (R1 larger); the expected values follow the part values.',
    },
    {
      kind: 'p',
      text: 'The measured voltages are about 1 % below the expected ones, and so is the gain, which goes with the collector current. The cause is in the instruments: the oscilloscope’s 1 MΩ and the multimeter’s 10 MΩ are both across the base, and together they take 2 µA from the divider’s 200 µA. The expected values leave the instruments out, as a calculation of the circuit does, and the difference is the size of what they take.',
    },
    {
      kind: 'p',
      text: 'The gain is measured from the base, not from the generator, so the input network (the coupling capacitor and the base divider) is not in it. The current gain is the voltage gain times the ratio of the input resistance R_1 ‖ R_2 ‖ r_π to the load.',
    },
  ],
  questions: [
    {
      id: 'q1',
      text: 'Why does the gain fall when C3 is taken off the emitter?',
      answer:
        'The emitter current through R4 makes a voltage that is subtracted from the input: negative feedback. The gain falls from g_m R_L′ to about R_L′ / R_4.',
    },
    {
      id: 'q2',
      text: 'What happens to the Q-point if β of the transistor doubles?',
      answer:
        'Very little: the base voltage is fixed by the divider and the emitter current by R4, so I_C changes by only a few per cent. That is why this bias is used.',
    },
    {
      id: 'q3',
      text: 'Why is the output 180° out of phase with the input?',
      answer:
        'A rise in the base voltage raises the collector current, which raises the drop across R3 and so lowers the collector voltage.',
    },
  ],
  solution,
};

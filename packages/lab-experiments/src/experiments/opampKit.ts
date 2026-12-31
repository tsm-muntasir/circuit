import type { SchematicDocument } from '@eee/circuit-engine';
import { Sketch } from '../sketch.ts';
import type { SolutionStep, Step, Task, Check } from '../types.ts';
import {
  GEN,
  SCOPE,
  generatorAt,
  generatorShape,
  timeBaseBand,
  transferTask,
  waveTask,
  coupling,
} from './acKit.ts';
import { psuAt, psuOn, recorded, voltageTask, within } from './anaKit.ts';

/**
 * The bench the op-amp experiments share (docs/ANALOG_LAB.md section 4): an LM741 in the breadboard at f1 on a supply of plus and
 * minus 9 V from two supplies, with the common on column 20, a feedback resistor R1 from the output to the inverting input, an
 * input resistor R2, a load R3 of 10 kΩ, a third supply PSU3 for a DC input, and the generator and scope for the AC ones.
 *
 *   pin 7 (V+)  upper half, column 2    pin 4 (V-)  lower half, column 4     pin 6 (out)  upper half, column 3
 *   pin 2 (-)   lower half, column 2    pin 3 (+)   lower half, column 3
 */

export const RAIL = 9;
export const U = 'LM741';

/** The parts and instruments that the op-amp experiments start with. */
export const opampStart = (extra: SolutionStep[] = []): SolutionStep[] => [
  { do: 'instrument', type: 'psu', ref: 'PSU1' },
  { do: 'instrument', type: 'psu', ref: 'PSU2' },
  { do: 'instrument', type: 'psu', ref: 'PSU3' },
  { do: 'instrument', type: 'dmm', ref: 'DMM1' },
  { do: 'instrument', type: 'fgen', ref: GEN },
  { do: 'instrument', type: 'scope', ref: SCOPE },
  { do: 'part', type: 'ic-dip8', ref: 'U1', x: -330, y: 130, set: { device: U } },
  ...extra,
];

/** The seating and the leads of the circuit that is the same in all of them. */
export const opampBuild = (): SolutionStep[] => [
  { do: 'seat', ref: 'U1', at: 'f1' },
  // The supply: V+ on pin 7, V- on pin 4, the common between the two supplies.
  { do: 'lead', from: 'PSU1.POS', to: 'a2' },
  { do: 'lead', from: 'PSU1.NEG', to: 'a20' },
  { do: 'lead', from: 'PSU2.POS', to: 'b20' },
  { do: 'lead', from: 'PSU2.NEG', to: 'g4' },
  ...psuOn('PSU1'),
  ...psuOn('PSU2'),
  { do: 'set', ref: 'PSU1', key: 'voltage', value: RAIL },
  { do: 'set', ref: 'PSU2', key: 'voltage', value: RAIL },
  { do: 'lead', from: 'c20', to: 'h20' },
  { do: 'lead', from: 'd20', to: 'd22' },
];

export const supplyStep: Step = {
  id: 'supply',
  text: 'Push the LM741 (U1) into the breadboard at f1 (pin 1 at f1, pin 8 at e1). Join PSU1 to pin 7 (plus) and PSU2 to pin 4 (minus), the minus of PSU1 and the plus of PSU2 to the common (column 20), set both supplies to 9 V and switch them on.',
  why: 'An op-amp is powered from above and below its signal: plus and minus 9 V about a common, which is also the zero of the input and the output. Without the supply there is no output at all.',
  hint: 'Type f1 for U1. Leads from PSU1.POS to a2, PSU1.NEG to a20, PSU2.POS to b20 and PSU2.NEG to g4, and jumpers from c20 to h20 and d20 to d22 for the common.',
  done: {
    kind: 'all',
    checks: [
      { kind: 'partPlaced', ref: 'U1', on: 'board' },
      { kind: 'joined', a: 'PSU1.POS', b: 'U1.7' },
      { kind: 'joined', a: 'PSU2.NEG', b: 'U1.4' },
      { kind: 'joined', a: 'PSU1.NEG', b: 'PSU2.POS' },
      { kind: 'outputEnabled', instrument: 'PSU1' },
      { kind: 'outputEnabled', instrument: 'PSU2' },
      psuAt('PSU1', RAIL),
      psuAt('PSU2', RAIL),
    ],
  },
};

/** Tasks on the output, by the multimeter on DC volts from the top of the load to the common. */
export const outputTask = (t: {
  id: string;
  label: string;
  expected: string;
  tolerance: Task['tolerance'];
  requires: readonly Check[];
  setup: string;
}): Task => voltageTask({ ...t, meter: 'DMM1', plus: 'R3.A', minus: 'R3.B' });

/** The checks that the generator is on a sine (or other shape) of this frequency and amplitude and the scope on a time base that shows it. */
export const acChecks = (f: number, amplitude: number, shape = 'sine'): Check[] => [
  generatorShape(shape),
  generatorAt(f),
  {
    kind: 'setting',
    instrument: GEN,
    key: 'amplitude',
    within: [amplitude * 0.995, amplitude * 1.005],
  },
  { kind: 'settingIs', instrument: GEN, key: 'output', value: true },
  { kind: 'setting', instrument: SCOPE, key: 'timeDiv', within: timeBaseBand(f) },
];

/** The 1-2-5 position of the time base nearest to a period, which is also in the band that a reading needs. */
export function timeDivFor(f: number): number {
  const [low, high] = timeBaseBand(f);
  const list = [
    1e-7, 2e-7, 5e-7, 1e-6, 2e-6, 5e-6, 1e-5, 2e-5, 5e-5, 1e-4, 2e-4, 5e-4, 1e-3, 2e-3, 5e-3, 1e-2,
  ];
  const inside = list.filter((t) => t >= low * 0.999 && t <= high * 1.001);
  return inside.reduce(
    (best, t) => (Math.abs(Math.log(t * f)) < Math.abs(Math.log(best * f)) ? t : best),
    inside[0]!,
  );
}

/** The steps that set the generator and the scope for a reading at `f`. */
export const acSettings = (f: number, amplitude: number, shape = 'sine'): SolutionStep[] => [
  { do: 'set', ref: GEN, key: 'shape', value: shape },
  { do: 'set', ref: GEN, key: 'frequency', value: f },
  { do: 'set', ref: GEN, key: 'amplitude', value: amplitude },
  { do: 'set', ref: GEN, key: 'output', value: true },
  { do: 'set', ref: SCOPE, key: 'timeDiv', value: timeDivFor(f) },
];

/** The scope's input is the input resistor's far end, its output the top of the load. */
export const gainTask = (t: {
  id: string;
  label: string;
  quantity: 'gain' | 'phase';
  expected: string;
  tolerance: Task['tolerance'];
  f: number;
  amplitude: number;
  extra?: readonly Check[];
}): Task =>
  transferTask({
    id: t.id,
    label: t.label,
    quantity: t.quantity,
    input: 'R2.B',
    output: 'R3.A',
    ground: 'R3.B',
    expected: t.expected,
    tolerance: t.tolerance,
    requires: [...acChecks(t.f, t.amplitude), ...(t.extra ?? [])],
    setup: `Set the generator to a sine of ${t.amplitude} V at ${t.f} Hz and the time base to show two periods or more.`,
  });

export { waveTask, coupling, recorded, within, psuAt };

/**
 * The diagram of an op-amp stage, for the page and the report. It is a picture of the circuit and the bench is not compared with
 * it: the op-amp is an eight-pin part whose pins the diagram's ideal amplifier does not have.
 */
export function stageDiagram(
  id: string,
  title: string,
  kind: 'inverting' | 'non-inverting' | 'integrator' | 'differentiator',
): SchematicDocument {
  const s = new Sketch(id, title);
  // The differentiator has a capacitor and a resistor in series on its input, so its amplifier is drawn 100 to the right.
  const dx = kind === 'differentiator' ? 100 : 0;
  s.part('v1', 'ac_voltage', { x: 60, y: 260 }, { amplitude: 0.1, frequency: 1000 }, 90);
  // The resistors are drawn in the order of their references: the feedback one is R1, the other R2.
  s.part('r1', 'resistor', { x: 280 + dx, y: 100 }, { resistance: 10000 }, 0);
  if (kind === 'differentiator')
    s.part('r2', 'resistor', { x: 230, y: 220 }, { resistance: 1000 }, 0);
  else if (kind !== 'integrator')
    s.part('r2', 'resistor', { x: 140, y: 220 }, { resistance: 1000 }, 0);
  else s.part('r2', 'resistor', { x: 140, y: 220 }, { resistance: 10000 }, 0);
  if (kind === 'integrator') s.part('c1', 'capacitor', { x: 280, y: 40 }, { capacitance: 1e-8 }, 0);
  if (kind === 'differentiator')
    s.part('c1', 'capacitor', { x: 130, y: 220 }, { capacitance: 1e-8 }, 0);
  s.part('u1', 'opamp_ideal', { x: 280 + dx, y: 200 }, {}, 0);
  s.part('g1', 'ground', { x: 60, y: 340 });
  s.part('g2', 'ground', { x: 160 + dx, y: 340 });
  s.wire(s.t('v1', 'N'), s.t('g1', 'G'));
  s.wire(s.t('r1', 'A'), s.t('u1', 'INN'), [
    { x: 220 + dx, y: 100 },
    { x: 220 + dx, y: 220 },
  ]);
  s.wire(s.t('u1', 'OUT'), s.t('r1', 'B'), [
    { x: 360 + dx, y: 200 },
    { x: 360 + dx, y: 100 },
  ]);
  if (kind === 'non-inverting') {
    s.wire(s.t('v1', 'P'), s.t('u1', 'INP'), [{ x: 60, y: 180 }]);
    s.wire(s.t('r2', 'B'), s.t('g2', 'G'), [{ x: 180, y: 340 }]);
    s.wire(s.t('r2', 'A'), s.t('u1', 'INN'), [{ x: 100, y: 220 }]);
  } else {
    s.wire(s.t('u1', 'INP'), s.t('g2', 'G'), [
      { x: 200 + dx, y: 180 },
      { x: 200 + dx, y: 340 },
    ]);
    if (kind === 'differentiator') {
      s.wire(s.t('v1', 'P'), s.t('c1', 'A'), [{ x: 60, y: 220 }]);
      s.wire(s.t('c1', 'B'), s.t('r2', 'A'));
      s.wire(s.t('r2', 'B'), s.t('u1', 'INN'), [{ x: 320, y: 220 }]);
    } else {
      s.wire(s.t('v1', 'P'), s.t('r2', 'A'), [{ x: 60, y: 220 }]);
      s.wire(s.t('r2', 'B'), s.t('u1', 'INN'), [{ x: 220, y: 220 }]);
    }
  }
  return s.doc;
}

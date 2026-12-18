import { Sketch } from '../sketch.ts';
import type { Check, Task } from '../types.ts';

/*
 * What the digital experiments have in common (docs/virtual-lab/04 section 10). The reading of each is the voltage at the
 * pin of a gate, flip-flop or counter, which a person reads as a level. The expected value is the level the truth table
 * gives, as the voltage a 74LS output has at that level, and it is written down here and in the tasks, not taken from the
 * simulator. The diagram is the output of the part at that level as a circuit, which is what the expected voltage is solved
 * from: a source of the level's voltage, the output resistance of the part, and the 10 megohm of the meter.
 */

/** A 74LS output at a high level, 1.6 V below a 5 V supply, and at a low level. */
export const HIGH_VOLTS = 3.4;
export const LOW_VOLTS = 0.25;

export function outputDiagram(slug: string, title: string) {
  const s = new Sketch(slug, title);
  s.part('v1', 'dc_voltage', { x: 100, y: 200 }, { voltage: HIGH_VOLTS }, 90);
  s.part('r1', 'resistor', { x: 240, y: 120 }, { resistance: 100 }, 0);
  s.part('r2', 'resistor', { x: 380, y: 200 }, { resistance: 1e7 }, 90);
  s.part('g1', 'ground', { x: 100, y: 320 });
  s.part('g2', 'ground', { x: 380, y: 320 });
  s.wire(s.t('v1', 'P'), s.t('r1', 'A'), [{ x: 100, y: 120 }]);
  s.wire(s.t('r1', 'B'), s.t('r2', 'A'), [{ x: 380, y: 120 }]);
  s.wire(s.t('r2', 'B'), s.t('g2', 'G'));
  s.wire(s.t('v1', 'N'), s.t('g1', 'G'));
  return s.doc;
}

/** One reading of a pin: its label, which meter, which pin, whether the table says it is high, and what has to be so first. */
export function pinTask(options: {
  id: string;
  label: string;
  meter: string;
  pin: string;
  high: boolean;
  setup: string;
  requires: readonly Check[];
}): Task {
  return {
    id: options.id,
    label: options.label,
    instrument: options.meter,
    measure: { kind: 'voltage', plus: options.pin, minus: 'PSU1.NEG' },
    expected: "v('R2.A','R2.B')",
    with: { V1: options.high ? HIGH_VOLTS : LOW_VOLTS },
    unit: 'V',
    tolerance: { absolute: 0.08 },
    setup: options.setup,
    requires: options.requires,
  };
}

/** A switch from an input to ground: closed, the input is low (0); open, it is high (1). */
export const level = (ref: string, value: 0 | 1): Check => ({
  kind: 'partValue',
  ref,
  key: 'closed',
  within: value === 0 ? [1, 1] : [0, 0],
});

export const SUPPLY_5V: Check = {
  kind: 'all',
  checks: [
    { kind: 'setting', instrument: 'PSU1', key: 'voltage', within: [4.9, 5.1] },
    { kind: 'outputEnabled', instrument: 'PSU1' },
  ],
};

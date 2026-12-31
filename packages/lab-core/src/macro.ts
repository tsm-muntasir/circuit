import type { Element } from '@eee/circuit-engine';

/**
 * Pieces of the macro-models of the op-amps and regulators (docs/ANALOG_LAB.md section 3), made of the engine's own parts.
 * Both limit what a stage can do the way a real one does, and with the same few elements: a gain in front, a clamp of diodes,
 * and a source that follows the clamped voltage.
 */

/** The voltage at which a clamp is set, after its gain: large against the 25 mV knee of a diode, so the corner is sharp. */
const CLAMP_VOLTS = 6;
/** The drop of a diode at the microamps that flow in a clamp that has only just begun to act. */
const CLAMP_DROP = 0.55;
const DIODE = { saturationCurrent: 1e-14, emissionCoefficient: 1 } as const;

export class Builder {
  readonly out: Element[] = [];
  readonly ref: string;
  constructor(ref: string) {
    this.ref = ref;
  }
  n = (s: string): string => `x:${this.ref}.${s}`;
  add(id: string, type: Element['type'], nodes: Record<string, string>, params: Element['params']) {
    this.out.push({ id: `${this.ref}.${id}`, type, nodes, params });
  }
}

/**
 * A voltage that is held between -limit and +limit after a gain: `from` is amplified by `gain` into a node, which two diodes
 * hold within `CLAMP_VOLTS` of `reference`, through a resistor so that the amplifier is not asked for the current. The
 * returned node is the clamped voltage, to be used as the control of another source.
 */
export function clamp(
  b: Builder,
  tag: string,
  control: { cp: string; cn: string },
  reference: string,
  gain: number,
): string {
  const node = b.n(`${tag}c`);
  b.add(
    `E${tag}`,
    'vcvs',
    { P: b.n(`${tag}e`), N: reference, CP: control.cp, CN: control.cn },
    { gain },
  );
  b.add(`R${tag}`, 'resistor', { A: b.n(`${tag}e`), B: node }, { resistance: 1e4 });
  b.add(
    `V${tag}p`,
    'dc_voltage',
    { P: b.n(`${tag}p`), N: reference },
    { voltage: CLAMP_VOLTS - CLAMP_DROP },
  );
  b.add(`D${tag}p`, 'diode', { A: node, K: b.n(`${tag}p`) }, DIODE);
  b.add(
    `V${tag}n`,
    'dc_voltage',
    { P: reference, N: b.n(`${tag}n`) },
    { voltage: CLAMP_VOLTS - CLAMP_DROP },
  );
  b.add(`D${tag}n`, 'diode', { A: b.n(`${tag}n`), K: node }, DIODE);
  return node;
}

/**
 * The output stage with a limit on its current: a source of the voltage `control` behind the resistance `ro`, which cannot
 * give or take more than `limit` amperes. The current is (control - out) / ro, as a Thevenin source has, but the voltage
 * across `ro` is first clamped to `limit * ro`: a transconductance of 1 / (ro gain) from the clamped voltage into the output.
 * The current is taken from `source` (by default `reference`): the op-amp's from its negative supply pin as the buffer of the earlier model took it, the regulator's from its input, which is where a series pass element gets it.
 */
export function limitedOutput(
  ref: string,
  nodes: { control: string; out: string; reference: string; source?: string },
  ro: number,
  limit: number,
): Element[] {
  const b = new Builder(ref);
  const gain = CLAMP_VOLTS / (limit * ro);
  const held = clamp(b, 'o', { cp: nodes.control, cn: nodes.out }, nodes.reference, gain);
  b.add(
    'Go',
    'vccs',
    { P: nodes.source ?? nodes.reference, N: nodes.out, CP: held, CN: nodes.reference },
    { transconductance: 1 / (ro * gain) },
  );
  return b.out;
}

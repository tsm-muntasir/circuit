import type { Element } from '@eee/circuit-engine';
import { diodeElements } from '../semiconductors.ts';
import type { DiodeModel } from '../semiconductors.ts';
import type { PartContext } from './models.ts';

/**
 * The parts that remember (docs/COMPONENT_LIBRARY.md section 4): a relay that has pulled in, a thyristor that has latched,
 * a 555 whose flip-flop is set. Each is a function of two things. `elements` is the circuit the part is in a given state
 * (state 0 or 1, or 2 for a thyristor that has been triggered and cannot hold). `next` is the state that follows from what
 * the solved circuit says about it: the voltage across a coil, the current through a gate and then through the device.
 *
 * The bench settles by solving, asking each part for its next state, and solving again until none changes. That finds
 * every state that holds still, and it is all that a DC solve can find: nothing here has a time. A relay does not take
 * 10 ms to pull in, and a 555 does not time out, so an astable or a monostable circuit does not run (it is found not to
 * settle, which the bench says). The state is kept with the part, like what a counter has counted, so a thyristor stays
 * latched after the gate current that fired it has gone.
 */

export interface LatchRead {
  /** The voltage between two nodes of the solved circuit, or undefined when either is not in it. */
  volts: (a: string, b: string) => number | undefined;
  /** The current of an element by its id (positive from its first terminal to its second), or undefined. */
  current: (id: string) => number | undefined;
}

export interface LatchNext {
  nodes: Record<string, string>;
  params: Record<string, number | string | boolean>;
  ref: string;
}

export interface LatchModel {
  elements: (c: PartContext, state: number) => Element[];
  next: (c: LatchNext, state: number, read: LatchRead) => number;
}

const resistor = (id: string, a: string, b: string, resistance: number): Element => ({
  id,
  type: 'resistor',
  nodes: { A: a, B: b },
  params: { resistance },
});

const between = (a: string, b: string, make: () => Element[]): Element[] => (a === b ? [] : make());

const junction = (ref: string, anode: string, cathode: string, model: DiodeModel): Element[] => {
  const d = diodeElements(ref, 'diode', anode, cathode, model);
  return d.resistor === undefined ? [d.device] : [d.resistor, d.device];
};

// ---------------------------------------------------------------------------------------------------------------
// The relay

/**
 * The relay is the Songle SRD family, which is on every board: a 5, 12 or 24 V coil of 70, 400 or 1600 ohm, pulled in at 75 %
 * of the coil voltage or more and let go at 10 % or less (the data sheet's own figures), with a contact of 0.1 ohm at most.
 * The coil is a resistor: its inductance has nothing to act on without a time.
 */
export const RELAYS: Readonly<
  Record<string, { nominal: number; coilOhms: number; pickup: number; release: number }>
> = {
  '5V': { nominal: 5, coilOhms: 70, pickup: 0.75 * 5, release: 0.1 * 5 },
  '12V': { nominal: 12, coilOhms: 400, pickup: 0.75 * 12, release: 0.1 * 12 },
  '24V': { nominal: 24, coilOhms: 1600, pickup: 0.75 * 24, release: 0.1 * 24 },
};
export const RELAY_CONTACT_OHMS = 0.1;

const relayOf = (coil: unknown): (typeof RELAYS)[string] => RELAYS[String(coil)] ?? RELAYS['5V']!;

export const RELAY: LatchModel = {
  elements(c, state) {
    const spec = relayOf(c.text('coil', '5V'));
    const out: Element[] = [];
    out.push(
      ...between(c.node('COIL1'), c.node('COIL2'), () => [
        resistor(`${c.ref}.Rc`, c.node('COIL1'), c.node('COIL2'), spec.coilOhms),
      ]),
    );
    // Pulled in: the common is joined to the normally open contact. Let go: to the normally closed one.
    const closed = state === 1 ? 'NO' : 'NC';
    out.push(
      ...between(c.node('COM'), c.node(closed), () => [
        resistor(`${c.ref}.Kc`, c.node('COM'), c.node(closed), RELAY_CONTACT_OHMS),
      ]),
    );
    return out;
  },
  next(c, state, read) {
    const spec = relayOf(c.params['coil']);
    const v = read.volts(c.nodes['COIL1']!, c.nodes['COIL2']!);
    if (v === undefined) return state;
    const volts = Math.abs(v);
    if (volts >= spec.pickup) return 1;
    if (volts <= spec.release) return 0;
    return state;
  },
};

// ---------------------------------------------------------------------------------------------------------------
// The thyristors

/**
 * The 2N5060 SCR: gate trigger 200 uA at most, hold 5 mA at most, 1.7 V on at 1.2 A at most. The on-state is 0.6 V, a
 * junction and 0.2 ohm in series, which is 1.4 V at 1.2 A and about 1.2 V at 0.1 A.
 */
export const SCR_SPEC = {
  gateTrigger: 200e-6,
  holding: 5e-3,
  onVolts: 0.6,
  onOhms: 0.2,
  gate: { saturationCurrent: 1e-14, emissionCoefficient: 1, seriesResistance: 100 } as DiodeModel,
  /** The leakage across the off device. */
  offOhms: 1e8,
  onJunction: {
    saturationCurrent: 1e-10,
    emissionCoefficient: 1,
    seriesResistance: 0,
  } as DiodeModel,
} as const;

/**
 * The BT136 TRIAC: gate trigger 11 mA in quadrants I to III and 30 mA in IV; holding 6 mA; 1.4 V on at 5 A (the data
 * sheet's typical). The on-state is 0.4 V, a junction and 0.08 ohm in series, which is 1.44 V at 5 A.
 */
export const TRIAC_SPEC = {
  gateTrigger: 11e-3,
  gateTriggerQuadrant4: 30e-3,
  holding: 6e-3,
  onVolts: 0.4,
  onOhms: 0.08,
  gate: { saturationCurrent: 1e-14, emissionCoefficient: 1, seriesResistance: 20 } as DiodeModel,
  offOhms: 1e8,
  onJunction: {
    saturationCurrent: 1e-10,
    emissionCoefficient: 1,
    seriesResistance: 0,
  } as DiodeModel,
} as const;

/** The conducting branch: a source of the on-state voltage, a junction and a resistance in series, from one pin to another. */
function onBranch(
  ref: string,
  from: string,
  to: string,
  spec: { onVolts: number; onOhms: number; onJunction: DiodeModel },
): Element[] {
  const a = `x:${ref}.a`;
  const b = `x:${ref}.b`;
  return [
    {
      id: `${ref}.V`,
      type: 'dc_voltage',
      nodes: { P: from, N: a },
      params: { voltage: spec.onVolts },
    },
    ...junction(`${ref}.D`, a, b, spec.onJunction),
    resistor(`${ref}.R`, b, to, spec.onOhms),
  ];
}

export const SCR: LatchModel = {
  elements(c, state) {
    const a = c.node('A');
    const k = c.node('K');
    const g = c.node('G');
    const out: Element[] = [];
    out.push(...between(g, k, () => junction(`${c.ref}.Dg`, g, k, SCR_SPEC.gate)));
    if (a !== k) {
      if (state === 1) out.push(...onBranch(`${c.ref}.on`, a, k, SCR_SPEC));
      else out.push(resistor(`${c.ref}.Roff`, a, k, SCR_SPEC.offOhms));
    }
    return out;
  },
  next(c, state, read) {
    const ig = read.current(`${c.ref}.Dg`) ?? 0;
    const gateOn = ig >= SCR_SPEC.gateTrigger;
    if (state === 0) return gateOn ? 1 : 0;
    if (state === 1) {
      const ia = read.current(`${c.ref}.on.D`) ?? 0;
      if (ia >= SCR_SPEC.holding) return 1;
      // It cannot hold: with the gate still driven it would fire again at once, so it waits for the gate to let go.
      return gateOn ? 2 : 0;
    }
    return gateOn ? 2 : 0;
  },
};

export const TRIAC: LatchModel = {
  elements(c, state) {
    const mt1 = c.node('MT1');
    const mt2 = c.node('MT2');
    const g = c.node('G');
    const out: Element[] = [];
    // The gate is a junction either way, so that a gate current of either sign is read.
    out.push(
      ...between(g, mt1, () => [
        ...junction(`${c.ref}.Dg`, g, mt1, TRIAC_SPEC.gate),
        ...junction(`${c.ref}.Dn`, mt1, g, TRIAC_SPEC.gate),
      ]),
    );
    if (mt1 !== mt2) {
      if (state === 1) {
        out.push(...onBranch(`${c.ref}.up`, mt2, mt1, TRIAC_SPEC));
        out.push(...onBranch(`${c.ref}.dn`, mt1, mt2, TRIAC_SPEC));
      } else out.push(resistor(`${c.ref}.Roff`, mt2, mt1, TRIAC_SPEC.offOhms));
    }
    return out;
  },
  next(c, state, read) {
    const positive = read.current(`${c.ref}.Dg`) ?? 0;
    const negative = read.current(`${c.ref}.Dn`) ?? 0;
    const ig = Math.max(positive, negative);
    const vmt = read.volts(c.nodes['MT2']!, c.nodes['MT1']!) ?? 0;
    // Quadrant IV: the main terminal 2 negative and the gate positive. It needs a stronger gate.
    const need =
      vmt < 0 && positive > negative ? TRIAC_SPEC.gateTriggerQuadrant4 : TRIAC_SPEC.gateTrigger;
    const gateOn = ig >= need;
    if (state === 0) return gateOn ? 1 : 0;
    if (state === 1) {
      const ia = Math.max(
        Math.abs(read.current(`${c.ref}.up.D`) ?? 0),
        Math.abs(read.current(`${c.ref}.dn.D`) ?? 0),
      );
      if (ia >= TRIAC_SPEC.holding) return 1;
      return gateOn ? 2 : 0;
    }
    return gateOn ? 2 : 0;
  },
};

// ---------------------------------------------------------------------------------------------------------------
// The 555

/**
 * The NE555, as its block diagram is drawn: three 5 kilohm resistors from the supply to ground, whose taps are the
 * threshold of the upper comparator (pin 5, two thirds of the supply unless something else drives it) and of the lower
 * (half of that); a flip-flop that the lower comparator sets and the upper one clears, and the reset pin overrides; an
 * output stage; and a discharge transistor that is on when the output is low.
 *
 * Output levels are the data sheet's typical ones, as a source and a resistance: high is 1.0 V below the supply behind 7
 * ohm (1.7 V below at 100 mA), low is 0.1 V at 10 mA. The supply current is 3.3 mA at 5 V and 10 mA at 15 V (a 1.5 kilohm
 * load). Discharge saturates at 0.1 V at 15 mA. The supply is 4.5 to 16 V.
 */
export const NE555 = {
  divider: 5000,
  supplyOhms: 1500,
  highDrop: 1.0,
  highOhms: 7,
  lowVolts: 0,
  lowOhms: 10,
  dischargeOhms: 7,
  resetBelow: 0.7,
  minSupply: 4.5,
  maxSupply: 16,
} as const;

export const TIMER: LatchModel = {
  elements(c, state) {
    const vcc = c.node('8');
    const gnd = c.node('1');
    const ctl = c.node('5');
    const out = c.node('3');
    const dis = c.node('7');
    const lo = `x:${c.ref}.lo`;
    const els: Element[] = [];
    if (vcc === gnd) return els;
    els.push(resistor(`${c.ref}.R1`, vcc, ctl, NE555.divider));
    els.push(resistor(`${c.ref}.R2`, ctl, lo, NE555.divider));
    els.push(resistor(`${c.ref}.R3`, lo, gnd, NE555.divider));
    // The rest of the supply current, so that the total is the data sheet's: 3.3 mA at 5 V.
    const rest = 1 / (1 / NE555.supplyOhms - 1 / (3 * NE555.divider));
    els.push(resistor(`${c.ref}.Rq`, vcc, gnd, rest));
    const inner = `x:${c.ref}.o`;
    if (state === 1) {
      els.push({
        id: `${c.ref}.Vo`,
        type: 'dc_voltage',
        nodes: { P: vcc, N: inner },
        params: { voltage: NE555.highDrop },
      });
      els.push(...between(inner, out, () => [resistor(`${c.ref}.Ro`, inner, out, NE555.highOhms)]));
    } else {
      els.push({
        id: `${c.ref}.Vo`,
        type: 'dc_voltage',
        nodes: { P: inner, N: gnd },
        params: { voltage: NE555.lowVolts },
      });
      els.push(...between(inner, out, () => [resistor(`${c.ref}.Ro`, inner, out, NE555.lowOhms)]));
      // The discharge transistor is on while the output is low.
      els.push(
        ...between(dis, gnd, () => [resistor(`${c.ref}.Rd`, dis, gnd, NE555.dischargeOhms)]),
      );
    }
    return els;
  },
  next(c, state, read) {
    const gnd = c.nodes['1']!;
    const supply = read.volts(c.nodes['8']!, gnd);
    if (supply === undefined || supply < 2.5) return 0;
    const control = read.volts(c.nodes['5']!, gnd);
    if (control === undefined) return state;
    const reset = read.volts(c.nodes['4']!, gnd);
    const threshold = read.volts(c.nodes['6']!, gnd);
    const trigger = read.volts(c.nodes['2']!, gnd);
    // Reset overrides everything; a trigger below half the control voltage overrides the threshold; a pin that is on
    // nothing reads as not asserted.
    if (reset !== undefined && reset < NE555.resetBelow) return 0;
    if (trigger !== undefined && trigger < control / 2) return 1;
    if (threshold !== undefined && threshold > control) return 0;
    return state;
  },
};

export const LATCH_MODELS: Readonly<Record<string, LatchModel>> = {
  relay: RELAY,
  scr: SCR,
  triac: TRIAC,
  ne555: TIMER,
};

/** Which latch model a part uses, if any. */
export function latchKind(
  type: string,
  params: Record<string, number | string | boolean> | undefined,
): string | undefined {
  if (type === 'relay' || type === 'scr' || type === 'triac') return type;
  if (type === 'ic-dip8' && params?.['device'] === 'NE555') return 'ne555';
  return undefined;
}

/** The pins each latching part is read at, by name, so that the settle loop can find their nodes. */
export const LATCH_PINS: Readonly<Record<string, readonly string[]>> = {
  relay: ['COIL1', 'COIL2'],
  scr: ['A', 'K', 'G'],
  triac: ['MT1', 'MT2', 'G'],
  ne555: ['1', '2', '3', '4', '5', '6', '7', '8'],
};

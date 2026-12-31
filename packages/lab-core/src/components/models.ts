import type { Element } from '@eee/circuit-engine';
import { REGULATOR_MODELS, regulatorElements } from '../regulator.ts';
import { DIODE_MODELS, diodeElements, ledModel } from '../semiconductors.ts';
import type { DiodeModel } from '../semiconductors.ts';

/**
 * The electrical models of the parts that are added in Phase 4 and that have no memory: what each one is, as the
 * engine's elements. A model is a function of the part's nodes and settings and nothing else, so it can be tested
 * without a bench. Every figure is the typical one of the data sheet named beside it, rounded; none is a copy of a
 * manufacturer's own model. What each model leaves out is in `docs/COMPONENT_LIBRARY.md` and in the library entry.
 */

export interface PartContext {
  ref: string;
  node: (terminal: string) => string;
  number: (key: string, fallback: number) => number;
  text: (key: string, fallback: string) => string;
  bool: (key: string) => boolean;
  analysis: 'dc' | 'dynamic';
  /** The chassis, as a node, when something on the bench is clipped to it. */
  earth?: string;
}

/**
 * The resistance between the two sides of a part that has two circuits in it (the windings of a transformer, the LED
 * and the transistor of an optocoupler). Real parts are 100 megohm to 100 gigohm; 1 gigohm is used, which is far above
 * anything the bench measures, and joins the two sides in the solver so that each has a reference to be solved against.
 */
export const ISOLATION_OHMS = 1e9;

/**
 * The same resistance in a solve in time. A secondary that floats on 1 gigaohm has a common-mode voltage that the Newton
 * iteration of a diode in its loop cannot settle: an error of a nanoampere moves it by a volt, and the solve never agrees with
 * itself. At 10 kilohm it settles, and nothing in the loop sees the difference, because the current of a closed secondary loop
 * is the same at both ends of it. What it does change is a current from one side to the other when a lead joins them: a
 * transformer measured with a lead from the primary to the secondary has 10 kilohm of isolation in the scope, and 1 gigaohm
 * in the ohmmeter.
 */
export const ISOLATION_DYNAMIC_OHMS = 1e4;

const isolation = (c: { analysis: 'dc' | 'dynamic' }): number =>
  c.analysis === 'dynamic' ? ISOLATION_DYNAMIC_OHMS : ISOLATION_OHMS;

/**
 * What keeps the two sides of a transformer in one solve, and each of them referenced. The windings are joined by the isolation
 * resistance. In a solve in time the primary is also tied to the chassis when something is clipped to it, by the same
 * resistance: the primary side is then solid, as it is on a real bench where the neutral is at the chassis through the
 * building's earth. Without that tie, the primary and the secondary float together as one cluster when every diode behind the
 * secondary is off, and the iteration that solves for the diodes loses its footing at each zero crossing of the supply.
 */
function isolationElements(
  c: PartContext,
  primary: string,
  secondary: string,
  ref: string,
): Element[] {
  const out = between(primary, secondary, () => [
    resistor(`${ref}.Riso`, primary, secondary, isolation(c)),
  ]);
  if (c.analysis === 'dynamic' && c.earth !== undefined && c.earth !== primary)
    out.push(resistor(`${ref}.Rearth`, primary, c.earth, ISOLATION_DYNAMIC_OHMS));
  return out;
}

const resistor = (id: string, a: string, b: string, resistance: number): Element => ({
  id,
  type: 'resistor',
  nodes: { A: a, B: b },
  params: { resistance },
});

/** The elements that join two nodes, left out when they are the same node: a part with both leads on one conductor does nothing. */
const between = (a: string, b: string, make: () => Element[]): Element[] => (a === b ? [] : make());

const junction = (
  ref: string,
  type: 'diode' | 'led',
  anode: string,
  cathode: string,
  model: DiodeModel,
  extra: Record<string, number | string> = {},
): Element[] => {
  const d = diodeElements(ref, type, anode, cathode, model, extra);
  return d.resistor === undefined ? [d.device] : [d.resistor, d.device];
};

// ---------------------------------------------------------------------------------------------------------------
// Passive

/** The rheostat: the track from one end to the wiper. At the end of its travel it is a wire. */
export function rheostatElements(c: PartContext): Element[] {
  const a = c.node('A');
  const w = c.node('W');
  const fraction = Math.min(1, Math.max(0, c.number('position', 50) / 100));
  return between(a, w, () => [
    fraction <= 0
      ? { id: c.ref, type: 'short', nodes: { A: a, B: w }, params: {} }
      : resistor(c.ref, a, w, c.number('resistance', 10000) * fraction),
  ]);
}

/**
 * A fuse is a resistor of its own: a 5 x 20 mm fast fuse is about 0.12 ohm per ampere of its rating (a half-ampere fuse is
 * about a quarter of an ohm cold). It opens when the current is twice its rating, which is the bench's rule for every part
 * that can fail (`ratings.ts`).
 */
export const FUSE_OHMS_AMPERE = 0.12;

export function fuseElements(c: PartContext): Element[] {
  return between(c.node('A'), c.node('B'), () => [
    resistor(c.ref, c.node('A'), c.node('B'), FUSE_OHMS_AMPERE / c.number('rating', 0.5)),
  ]);
}

/**
 * A transformer as two coupled inductors with the resistance of each winding in series. The secondary inductance is the
 * primary's divided by the square of the turns ratio. A transformer has no DC path from one winding to the other, so on
 * a DC solve each winding is only its own resistance.
 */
export function transformerElements(c: PartContext): Element[] {
  const ratio = c.number('turnsRatio', 2);
  const lp = c.number('primaryInductance', 0.1);
  const rp = c.number('primaryResistance', 5);
  const rs = c.number('secondaryResistance', 1.25);
  const p1 = c.node('P1');
  const p2 = c.node('P2');
  const s1 = c.node('S1');
  const s2 = c.node('S2');
  const out: Element[] = [];
  const pIn = rp > 0 ? `x:${c.ref}.p` : p1;
  const sIn = rs > 0 ? `x:${c.ref}.s` : s1;
  if (rp > 0) out.push(resistor(`${c.ref}.Rp`, p1, pIn, rp));
  if (rs > 0) out.push(resistor(`${c.ref}.Rs`, s1, sIn, rs));
  out.push(...isolationElements(c, p2, s2, c.ref));
  out.push({
    id: c.ref,
    type: 'coupled_inductors',
    nodes: { A1: pIn, B1: p2, A2: sIn, B2: s2 },
    params: {
      inductance1: lp,
      inductance2: lp / (ratio * ratio),
      coupling: c.number('coupling', 0.98),
    },
  });
  return out;
}

/**
 * A transformer with a centre tap on its secondary: 230 V to 12-0-12 V. Each half of the secondary is coupled to its own copy
 * of the primary, and the two copies are in parallel across the primary pins, each with twice the primary inductance, so
 * that together they are the primary's. A half of the secondary then has the voltage of the primary over the turns ratio,
 * and takes a current of 1 / ratio of its own from the primary, as one winding on one core does. The windings of the halves
 * have the opposite sense about the centre tap, so S1 and S2 are 180 degrees apart. The resistance of each half is in series
 * with its end. A part of this kind has no DC path between the primary and the secondary but the 1 gigaohm of isolation.
 */
export function transformerCtElements(c: PartContext): Element[] {
  const ratio = c.number('turnsRatio', 19.2);
  const lp = c.number('primaryInductance', 20);
  const rp = c.number('primaryResistance', 60);
  const rs = c.number('secondaryResistance', 3);
  const k = c.number('coupling', 0.995);
  const p1 = c.node('P1');
  const p2 = c.node('P2');
  const s1 = c.node('S1');
  const ct = c.node('CT');
  const s2 = c.node('S2');
  const out: Element[] = [];
  // The primary's resistance is in front of both copies. The second copy has a tenth of an ohm of its own: without it a DC solve, in
  // which an inductor is a wire, would see two wires in parallel across the supply, a loop of ideal voltage sources.
  const pA = rp > 0 ? `x:${c.ref}.p` : p1;
  const pB = `x:${c.ref}.pb`;
  const aIn = rs > 0 ? `x:${c.ref}.a` : s1;
  const bIn = rs > 0 ? `x:${c.ref}.b` : s2;
  if (rp > 0) out.push(resistor(`${c.ref}.Rp`, p1, pA, rp));
  out.push(resistor(`${c.ref}.Rpb`, pA, pB, 0.1));
  if (rs > 0) {
    out.push(resistor(`${c.ref}.Ra`, s1, aIn, rs));
    out.push(resistor(`${c.ref}.Rb`, s2, bIn, rs));
  }
  out.push(...isolationElements(c, p2, ct, c.ref));
  const half = (id: string, primary: string, from: string, to: string): Element => ({
    id: `${c.ref}.${id}`,
    type: 'coupled_inductors',
    nodes: { A1: primary, B1: p2, A2: from, B2: to },
    params: { inductance1: 2 * lp, inductance2: (2 * lp) / (ratio * ratio), coupling: k },
  });
  out.push(half('La', pA, aIn, ct), half('Lb', pB, ct, bIn));
  return out;
}

/** The push button: the two pins of each side are one contact, and pressing joins the sides. */
export function pushButtonElements(c: PartContext): Element[] {
  const out: Element[] = [];
  const n = (k: string): string => c.node(k);
  out.push(...between(n('1'), n('2'), () => [short(`${c.ref}.J12`, n('1'), n('2'))]));
  out.push(...between(n('3'), n('4'), () => [short(`${c.ref}.J34`, n('3'), n('4'))]));
  if (c.bool('pressed'))
    out.push(
      ...between(n('1'), n('3'), () => [
        {
          id: `${c.ref}.SW`,
          type: 'switch',
          nodes: { A: n('1'), B: n('3') },
          params: { closed: true },
        },
      ]),
    );
  return out;
}

const short = (id: string, a: string, b: string): Element => ({
  id,
  type: 'short',
  nodes: { A: a, B: b },
  params: {},
});

/** The slide switch: the common contact is joined to the throw the position names. */
export function spdtElements(c: PartContext): Element[] {
  const throwName = c.text('throw', 'A') === 'B' ? 'B' : 'A';
  return between(c.node('COM'), c.node(throwName), () => [
    {
      id: c.ref,
      type: 'switch',
      nodes: { A: c.node('COM'), B: c.node(throwName) },
      params: { closed: true },
    },
  ]);
}

// ---------------------------------------------------------------------------------------------------------------
// Semiconductors

/**
 * The BPW34 photodiode: 80 microamperes of photocurrent for each milliwatt per square centimetre at 950 nm (its data sheet
 * gives 80 uA at 1 mW/cm2, and 2 nA of dark current). A diode of saturation current 2 nA and emission coefficient 1.25
 * gives the 2 nA of dark current and an open-circuit voltage of 0.34 V at 1 mW/cm2 (the data sheet's 0.35 V).
 */
export const PHOTODIODE = {
  amperesPerMilliwattCm2: 80e-6,
  model: { saturationCurrent: 2e-9, emissionCoefficient: 1.25, seriesResistance: 5 } as DiodeModel,
} as const;

export function photodiodeElements(c: PartContext): Element[] {
  const a = c.node('A');
  const k = c.node('K');
  return between(a, k, () => {
    const out = junction(c.ref, 'diode', a, k, PHOTODIODE.model);
    const photocurrent = PHOTODIODE.amperesPerMilliwattCm2 * c.number('irradiance', 1);
    // The photocurrent runs inside the diode from the cathode to the anode, so the anode is the positive terminal.
    if (photocurrent > 0)
      out.push({
        id: `${c.ref}.Iph`,
        type: 'dc_current',
        nodes: { A: k, B: a },
        params: { current: photocurrent },
      });
    return out;
  });
}

/** The four diodes of a bridge, each a 1N4007 (the DB107 is four of them in one package). */
export function bridgeElements(c: PartContext): Element[] {
  const model = DIODE_MODELS['1N4007']!;
  const ac1 = c.node('AC1');
  const ac2 = c.node('AC2');
  const plus = c.node('+');
  const minus = c.node('-');
  const out: Element[] = [];
  const diode = (id: string, anode: string, cathode: string): void => {
    if (anode !== cathode) out.push(...junction(`${c.ref}.${id}`, 'diode', anode, cathode, model));
  };
  diode('D1', ac1, plus);
  diode('D2', ac2, plus);
  diode('D3', minus, ac1);
  diode('D4', minus, ac2);
  return out;
}

/**
 * The BS250 P-channel MOSFET. Its data sheet gives a threshold of -1 to -3.5 V (2 V is used) and an on-resistance of at most
 * 14 ohm at -10 V and 0.2 A. A transconductance parameter of 0.016 A/V2 gives 1 / (K (Vgs - Vt)) = 7.8 ohm in the triode
 * region at -10 V, inside that limit.
 */
export const PMOS_MODELS: Readonly<
  Record<
    string,
    { thresholdVoltage: number; transconductanceParameter: number; channelLengthModulation: number }
  >
> = {
  BS250: { thresholdVoltage: 2, transconductanceParameter: 0.016, channelLengthModulation: 0.01 },
};

export function pmosElements(c: PartContext): Element[] {
  const model = PMOS_MODELS[c.text('model', 'BS250')] ?? PMOS_MODELS['BS250']!;
  return [
    {
      id: c.ref,
      type: 'mosfet_p',
      nodes: { D: c.node('D'), G: c.node('G'), S: c.node('S') },
      params: { ...model },
    },
  ];
}

/**
 * An optocoupler of the PC817 kind: an infrared LED (1.2 V at 20 mA, the data sheet's typical) and a phototransistor whose
 * collector current is the current transfer ratio times the LED current. The ratio is the data sheet's 50 to 600 % at 5 mA
 * and 5 V; the part's setting chooses a point in that range. The phototransistor is a transistor with its base driven by a
 * source of the LED current times the ratio over the transistor's gain, so that it saturates the way a transistor does.
 */
export const OPTO = {
  led: { saturationCurrent: 9.5e-15, emissionCoefficient: 1.5, seriesResistance: 5 } as DiodeModel,
  beta: 150,
  transistor: { saturationCurrent: 1e-14, betaForward: 150, betaReverse: 2 },
} as const;

export function optocouplerElements(c: PartContext): Element[] {
  const a = c.node('A');
  const k = c.node('K');
  const col = c.node('C');
  const em = c.node('E');
  const out: Element[] = [];
  const anode = `x:${c.ref}.a`;
  const base = `x:${c.ref}.b`;
  if (a !== k) {
    // A zero-volt source in front of the LED measures its current for the controlled source.
    out.push({
      id: `${c.ref}.Vs`,
      type: 'dc_voltage',
      nodes: { P: a, N: anode },
      params: { voltage: 0 },
    });
    out.push(...junction(`${c.ref}.D`, 'diode', anode, k, OPTO.led));
    out.push({
      id: `${c.ref}.F`,
      type: 'cccs',
      nodes: { A: em, B: base },
      params: { gain: c.number('ctr', 100) / 100 / OPTO.beta },
      control: { kind: 'current', elementId: `${c.ref}.Vs` },
    } as Element);
  }
  out.push(...between(k, em, () => [resistor(`${c.ref}.Riso`, k, em, ISOLATION_OHMS)]));
  if (col !== em) {
    out.push({
      id: `${c.ref}.Q`,
      type: 'bjt_npn',
      nodes: { C: col, B: base, E: em },
      params: { ...OPTO.transistor },
    });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Displays and sources

export const SEGMENTS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'DP'] as const;

/** A seven-segment display: one LED for each segment, joined at a common pin (the two common pins are one). */
export function sevenSegmentElements(c: PartContext): Element[] {
  const colour = c.text('colour', 'red');
  const model = ledModel(colour);
  const common = c.node('COM1');
  const out: Element[] = [];
  out.push(
    ...between(common, c.node('COM2'), () => [short(`${c.ref}.Jc`, common, c.node('COM2'))]),
  );
  const anodeCommon = c.text('common', 'cathode') === 'anode';
  for (const segment of SEGMENTS) {
    const pin = c.node(segment);
    out.push(
      ...between(pin, common, () =>
        anodeCommon
          ? junction(`${c.ref}.${segment}`, 'led', common, pin, model, { color: colour })
          : junction(`${c.ref}.${segment}`, 'led', pin, common, model, { color: colour }),
      ),
    );
  }
  return out;
}

/** The resistor of a logic indicator, as on a trainer board: 330 ohm, about 8 mA from 3.3 V. */
export const INDICATOR_OHMS = 330;

export function indicatorElements(c: PartContext): Element[] {
  const inp = c.node('IN');
  const gnd = c.node('GND');
  const colour = c.text('colour', 'red');
  const mid = `x:${c.ref}.led`;
  return between(inp, gnd, () => [
    resistor(`${c.ref}.R`, inp, mid, INDICATOR_OHMS),
    ...junction(c.ref, 'led', mid, gnd, ledModel(colour), { color: colour }),
  ]);
}

/**
 * The logic probe: a high input resistance (1 megohm to its ground), and the 20 mA or so a probe with LEDs takes from its
 * supply (a resistance of 250 ohm across it, which is 20 mA at 5 V).
 */
export const PROBE = { inputOhms: 1e6, supplyOhms: 250 } as const;

export function probeElements(c: PartContext): Element[] {
  const inp = c.node('IN');
  const vcc = c.node('VCC');
  const gnd = c.node('GND');
  return [
    ...between(inp, gnd, () => [resistor(`${c.ref}.Rin`, inp, gnd, PROBE.inputOhms)]),
    ...between(vcc, gnd, () => [resistor(`${c.ref}.Rq`, vcc, gnd, PROBE.supplyOhms)]),
  ];
}

/** The output resistance of the clock source. */
export const CLOCK_OUTPUT_OHMS = 100;

/**
 * The clock source: a square wave of the set voltage and frequency, through 100 ohm. The DC solve of the bench cannot
 * follow a wave, so it uses the level that the part's `level` setting holds (the manual clock). The scope and the AC
 * meter see the wave.
 */
export function clockElements(c: PartContext): Element[] {
  const out = c.node('OUT');
  const gnd = c.node('GND');
  const inner = `x:${c.ref}.int`;
  const volts = c.number('voltage', 5);
  return between(out, gnd, () => [
    c.analysis === 'dynamic'
      ? {
          id: `${c.ref}.V`,
          type: 'ac_voltage',
          nodes: { P: inner, N: gnd },
          params: {
            shape: 'pulse',
            amplitude: volts,
            frequency: c.number('frequency', 1000),
            phase: 0,
            dcOffset: 0,
            duty: c.number('duty', 50),
          },
        }
      : {
          id: `${c.ref}.V`,
          type: 'dc_voltage',
          nodes: { P: inner, N: gnd },
          params: { voltage: c.bool('level') ? volts : 0 },
        },
    resistor(`${c.ref}.Rout`, inner, out, CLOCK_OUTPUT_OHMS),
  ]);
}

// ---------------------------------------------------------------------------------------------------------------
// Regulators and the extra devices that are not in `netlist.ts`

export function negativeRegulatorElements(c: PartContext): Element[] {
  const model = REGULATOR_MODELS[c.text('model', '7905')] ?? REGULATOR_MODELS['7905']!;
  return regulatorElements(
    c.ref,
    { inp: c.node('IN'), com: c.node('COM'), out: c.node('OUT') },
    model,
  );
}

/** The adjustable regulator: its ADJ pin is the common of the macro-model, the output being 1.25 V above it. */
export function adjustableRegulatorElements(c: PartContext): Element[] {
  const model = REGULATOR_MODELS[c.text('model', 'LM317')] ?? REGULATOR_MODELS['LM317']!;
  return regulatorElements(
    c.ref,
    { inp: c.node('IN'), com: c.node('ADJ'), out: c.node('OUT') },
    model,
  );
}

/** The models that have no memory, by part type. */
export const STATELESS: Readonly<Record<string, (c: PartContext) => Element[]>> = {
  rheostat: rheostatElements,
  transformer: transformerElements,
  'transformer-ct': transformerCtElements,
  fuse: fuseElements,
  photodiode: photodiodeElements,
  'bridge-rectifier': bridgeElements,
  'mosfet-p': pmosElements,
  optocoupler: optocouplerElements,
  'regulator-neg': negativeRegulatorElements,
  'regulator-adj': adjustableRegulatorElements,
  'switch-spdt': spdtElements,
  'push-button': pushButtonElements,
  'seven-segment': sevenSegmentElements,
  'logic-indicator': indicatorElements,
  'logic-probe': probeElements,
  'clock-source': clockElements,
};

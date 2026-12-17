import type { Element, NodeId } from '../compile/circuit.ts';
import type { ElementType } from '../model/elements.ts';

/**
 * The nonlinear devices: the equations that give each terminal current from the terminal voltages, their derivatives,
 * and the linear elements that stand for a device at one operating point (docs/virtual-lab/02 section 5.3).
 *
 * Every current here is the current INTO a terminal, as everywhere in the engine. The equations are written once. The
 * derivatives are written out by hand and are checked against finite differences in the tests.
 */

export const NONLINEAR_TYPES: ReadonlySet<ElementType> = new Set<ElementType>([
  'diode',
  'zener',
  'led',
  'bjt_npn',
  'bjt_pnp',
  'mosfet_n',
  'mosfet_p',
]);

export const isNonlinear = (element: Element): boolean => NONLINEAR_TYPES.has(element.type);

/** The thermal voltage at 300 K, in volts. */
export const THERMAL_VOLTAGE = 0.025852;
/** The Early voltage of the transistors, in volts. */
export const EARLY_VOLTAGE = 100;
/** The current a Zener diode has at its breakdown voltage, in amperes, and the slope of its knee. */
export const ZENER_TEST_CURRENT = 5e-3;
export const ZENER_EMISSION = 1.5;
/** A conductance across every junction, as SPICE has, so that a reverse biased junction is never singular. */
export const JUNCTION_GMIN = 1e-12;

/** Beyond this the exponential is continued by its tangent, so that no iterate overflows. */
const EXP_LIMIT = 80;
function limitedExp(x: number): { value: number; slope: number } {
  if (x <= EXP_LIMIT) {
    const e = Math.exp(x);
    return { value: e, slope: e };
  }
  const e = Math.exp(EXP_LIMIT);
  return { value: e * (1 + x - EXP_LIMIT), slope: e };
}

const num = (element: Element, key: string, fallback: number): number => {
  const value = element.params[key];
  return typeof value === 'number' ? value : fallback;
};

/** What one terminal voltage combination gives: the current and its derivatives. */
export interface Evaluation {
  /** The terminal currents into each terminal, in the order of the device's own terminals. */
  currents: number[];
  /** `jacobian[t][k]` is the derivative of the current into terminal t with respect to controlling voltage k. */
  jacobian: number[][];
}

/**
 * The voltages a device is controlled by, in the order the device's evaluation takes them: the diodes have one (across
 * the junction), the bipolar transistors two (base-emitter and base-collector), the MOSFETs two (gate-source and
 * drain-source).
 */
export function controlNames(type: ElementType): readonly string[] {
  switch (type) {
    case 'diode':
    case 'zener':
    case 'led':
      return ['vd'];
    case 'bjt_npn':
    case 'bjt_pnp':
      return ['vbe', 'vbc'];
    default:
      return ['vgs', 'vds'];
  }
}

/** The controlling voltages of a device from the voltages at its terminals. */
export function controlVoltages(element: Element, voltage: (node: NodeId) => number): number[] {
  const v = (terminal: string): number => voltage(element.nodes[terminal]!);
  switch (element.type) {
    case 'diode':
    case 'zener':
    case 'led':
      return [v('A') - v('K')];
    case 'bjt_npn':
    case 'bjt_pnp':
      return [v('B') - v('E'), v('B') - v('C')];
    default:
      return [v('G') - v('S'), v('D') - v('S')];
  }
}

/** The terminals of a device in the order of the currents `evaluate` returns. */
export function deviceTerminals(type: ElementType): readonly string[] {
  switch (type) {
    case 'diode':
    case 'zener':
    case 'led':
      return ['A', 'K'];
    case 'bjt_npn':
    case 'bjt_pnp':
      return ['C', 'B', 'E'];
    default:
      return ['D', 'G', 'S'];
  }
}

/** The voltage above which the junction current is so steep that a step in it has to be limited (SPICE's Vcrit). */
export function criticalVoltage(element: Element): number {
  const [is, n] = junction(element);
  return n * THERMAL_VOLTAGE * Math.log((n * THERMAL_VOLTAGE) / (Math.SQRT2 * is));
}

/** The saturation current and the emission coefficient times the thermal voltage of the (first) junction. */
export function junction(element: Element): [number, number] {
  return [
    num(element, 'saturationCurrent', 1e-14),
    element.type === 'diode' || element.type === 'zener' || element.type === 'led'
      ? num(element, 'emissionCoefficient', 1)
      : 1,
  ];
}

function evaluateDiode(element: Element, vd: number): Evaluation {
  const is = num(element, 'saturationCurrent', 1e-14);
  const n = num(element, 'emissionCoefficient', 1);
  const vt = n * THERMAL_VOLTAGE;
  const forward = limitedExp(vd / vt);
  let current = is * (forward.value - 1) + JUNCTION_GMIN * vd;
  let slope = (is * forward.slope) / vt + JUNCTION_GMIN;
  if (element.type === 'zener') {
    const vz = num(element, 'breakdownVoltage', 5.1);
    const vtz = ZENER_EMISSION * THERMAL_VOLTAGE;
    const back = limitedExp(-(vd + vz) / vtz);
    current -= ZENER_TEST_CURRENT * back.value;
    slope += (ZENER_TEST_CURRENT * back.slope) / vtz;
  }
  return { currents: [current, -current], jacobian: [[slope], [-slope]] };
}

/** The Ebers-Moll transport model with the Early effect, for an NPN. A PNP is this with every voltage and current negated. */
function evaluateBjtNpn(element: Element, vbe: number, vbc: number): Evaluation {
  const is = num(element, 'saturationCurrent', 1e-14);
  const bf = num(element, 'betaForward', 100);
  const br = num(element, 'betaReverse', 1);
  const f = limitedExp(vbe / THERMAL_VOLTAGE);
  const r = limitedExp(vbc / THERMAL_VOLTAGE);
  const iF = is * (f.value - 1) + JUNCTION_GMIN * vbe;
  const iR = is * (r.value - 1) + JUNCTION_GMIN * vbc;
  const gF = (is * f.slope) / THERMAL_VOLTAGE + JUNCTION_GMIN;
  const gR = (is * r.slope) / THERMAL_VOLTAGE + JUNCTION_GMIN;
  // The Early factor grows as the collector goes above the base; it is kept positive so a wild iterate cannot flip the device.
  const early = Math.max(0.1, 1 - vbc / EARLY_VOLTAGE);
  const earlySlope = 1 - vbc / EARLY_VOLTAGE > 0.1 ? -1 / EARLY_VOLTAGE : 0;
  const transport = (iF - iR) * early;
  const ic = transport - iR / br;
  const ib = iF / bf + iR / br;
  const dIcDbe = gF * early;
  const dIcDbc = -gR * early + (iF - iR) * earlySlope - gR / br;
  const dIbDbe = gF / bf;
  const dIbDbc = gR / br;
  return {
    currents: [ic, ib, -(ic + ib)],
    jacobian: [
      [dIcDbe, dIcDbc],
      [dIbDbe, dIbDbc],
      [-(dIcDbe + dIbDbe), -(dIcDbc + dIbDbc)],
    ],
  };
}

/** The drain current of an N-channel level-1 MOSFET with drain above source, and its derivatives with respect to vgs and vds. */
function mosForward(
  vgs: number,
  vds: number,
  vt: number,
  k: number,
  lambda: number,
): { id: number; gm: number; gds: number } {
  const vov = vgs - vt;
  if (vov <= 0) return { id: 0, gm: 0, gds: 0 };
  const clm = 1 + lambda * vds;
  if (vds < vov) {
    return {
      id: k * (vov * vds - (vds * vds) / 2) * clm,
      gm: k * vds * clm,
      gds: k * (vov - vds) * clm + k * lambda * (vov * vds - (vds * vds) / 2),
    };
  }
  return {
    id: (k / 2) * vov * vov * clm,
    gm: k * vov * clm,
    gds: (k / 2) * lambda * vov * vov,
  };
}

function evaluateMosN(element: Element, vgs: number, vds: number): Evaluation {
  const vt = num(element, 'thresholdVoltage', 1);
  const k = num(element, 'transconductanceParameter', 2e-3);
  const lambda = num(element, 'channelLengthModulation', 0);
  let id: number;
  let gm: number;
  let gds: number;
  if (vds >= 0) {
    ({ id, gm, gds } = mosForward(vgs, vds, vt, k, lambda));
  } else {
    // The channel is symmetric: with the drain below the source the two swap roles.
    const swapped = mosForward(vgs - vds, -vds, vt, k, lambda);
    id = -swapped.id;
    gm = -swapped.gm;
    gds = swapped.gm + swapped.gds;
  }
  // A conductance across the channel keeps the cut-off device from being singular.
  id += JUNCTION_GMIN * vds;
  gds += JUNCTION_GMIN;
  return {
    currents: [id, 0, -id],
    jacobian: [
      [gm, gds],
      [0, 0],
      [-gm, -gds],
    ],
  };
}

/**
 * Whether the junction equations are past the point where the exponential is continued by its tangent. Past it the
 * current is not that of the equation, so a result there would be a made-up number.
 */
export function overdriven(element: Element, controls: readonly number[]): boolean {
  switch (element.type) {
    case 'diode':
    case 'led':
      return controls[0]! / (num(element, 'emissionCoefficient', 1) * THERMAL_VOLTAGE) > EXP_LIMIT;
    case 'zener': {
      const vd = controls[0]!;
      const vz = num(element, 'breakdownVoltage', 5.1);
      return (
        vd / (num(element, 'emissionCoefficient', 1) * THERMAL_VOLTAGE) > EXP_LIMIT ||
        -(vd + vz) / (ZENER_EMISSION * THERMAL_VOLTAGE) > EXP_LIMIT
      );
    }
    case 'bjt_npn':
      return controls.some((v) => v / THERMAL_VOLTAGE > EXP_LIMIT);
    case 'bjt_pnp':
      return controls.some((v) => -v / THERMAL_VOLTAGE > EXP_LIMIT);
    default:
      return false;
  }
}

/** The terminal currents of a device at its controlling voltages, and the derivatives of each. */
export function evaluate(element: Element, controls: readonly number[]): Evaluation {
  const c = (k: number): number => controls[k]!;
  switch (element.type) {
    case 'diode':
    case 'zener':
    case 'led':
      return evaluateDiode(element, c(0));
    case 'bjt_npn':
      return evaluateBjtNpn(element, c(0), c(1));
    case 'bjt_pnp': {
      const e = evaluateBjtNpn(element, -c(0), -c(1));
      return { currents: e.currents.map((i) => -i), jacobian: e.jacobian };
    }
    case 'mosfet_n':
      return evaluateMosN(element, c(0), c(1));
    case 'mosfet_p': {
      const e = evaluateMosN(element, -c(0), -c(1));
      return { currents: e.currents.map((i) => -i), jacobian: e.jacobian };
    }
    default:
      throw new Error(`${element.id} is not a nonlinear device`);
  }
}

/** The terminal currents of a device at the voltages of its terminals, by terminal name. */
export function deviceCurrents(
  element: Element,
  voltage: (node: NodeId) => number,
): Record<string, number> {
  const evaluation = evaluate(element, controlVoltages(element, voltage));
  const out: Record<string, number> = {};
  deviceTerminals(element.type).forEach((terminal, i) => {
    out[terminal] = evaluation.currents[i]!;
  });
  return out;
}

/**
 * Linear elements that behave like the device near `controls`: a current into each terminal of
 * `I(controls) + J (v - controls)`. Controlled sources carry the derivatives, and current sources carry what is left.
 * Every one of them has the device's own terminals as its nodes, so the companion adds no node and no branch.
 */
export function companions(element: Element, controls: readonly number[]): Element[] {
  const evaluation = evaluate(element, controls);
  const id = element.id;
  const node = (terminal: string): NodeId => element.nodes[terminal]!;
  const out: Element[] = [];
  const source = (suffix: string, into: string, from: string, value: number): void => {
    out.push({
      id: `${id}#${suffix}`,
      type: 'dc_current',
      nodes: { A: node(into), B: node(from) },
      params: { current: value },
    });
  };
  const gm = (suffix: string, p: string, n: string, cp: string, cn: string, g: number): void => {
    out.push({
      id: `${id}#${suffix}`,
      type: 'vccs',
      nodes: { P: node(p), N: node(n), CP: node(cp), CN: node(cn) },
      params: { transconductance: g },
    });
  };
  const J = evaluation.jacobian;
  const I = evaluation.currents;
  switch (element.type) {
    case 'diode':
    case 'zener':
    case 'led': {
      gm('g', 'A', 'K', 'A', 'K', J[0]![0]!);
      source('i', 'A', 'K', I[0]! - J[0]![0]! * controls[0]!);
      break;
    }
    case 'bjt_npn':
    case 'bjt_pnp': {
      // Controls are vbe and vbc. With the emitter as the reference, u = Vb - Ve and w = Vc - Ve, and vbc = u - w.
      const [u0, vbc0] = [controls[0]!, controls[1]!];
      const w0 = u0 - vbc0;
      for (const [t, row, terminal] of [
        ['c', 0, 'C'],
        ['b', 1, 'B'],
      ] as const) {
        const du = J[row]![0]! + J[row]![1]!;
        const dw = -J[row]![1]!;
        gm(`${t}u`, terminal, 'E', 'B', 'E', du);
        gm(`${t}w`, terminal, 'E', 'C', 'E', dw);
        source(`${t}i`, terminal, 'E', I[row]! - du * u0 - dw * w0);
      }
      break;
    }
    default: {
      const [vgs0, vds0] = [controls[0]!, controls[1]!];
      gm('gm', 'D', 'S', 'G', 'S', J[0]![0]!);
      gm('gds', 'D', 'S', 'D', 'S', J[0]![1]!);
      source('i', 'D', 'S', I[0]! - J[0]![0]! * vgs0 - J[0]![1]! * vds0);
      break;
    }
  }
  return out;
}

/** The elements that hold a device's exact currents at one set of controlling voltages, as current sources. */
export function frozen(element: Element, controls: readonly number[]): Element[] {
  const currents = evaluate(element, controls).currents;
  const terminals = deviceTerminals(element.type);
  const out: Element[] = [];
  const reference = terminals[terminals.length - 1]!;
  terminals.slice(0, -1).forEach((terminal, i) => {
    out.push({
      id: `${element.id}#f${terminal}`,
      type: 'dc_current',
      nodes: { A: element.nodes[terminal]!, B: element.nodes[reference]! },
      params: { current: currents[i]! },
    });
  });
  return out;
}

/**
 * Resistors that join a device's terminals the way the device does, for the checks that look at how a circuit is
 * connected and know nothing of devices: a floating part is a floating part with or without a junction in it.
 */
export function skeleton(element: Element): Element[] {
  const terminals = deviceTerminals(element.type);
  const out: Element[] = [];
  terminals.slice(1).forEach((terminal, i) => {
    out.push({
      id: `${element.id}#s${i}`,
      type: 'resistor',
      nodes: { A: element.nodes[terminals[0]!]!, B: element.nodes[terminal]! },
      params: { resistance: 1e6 },
    });
  });
  return out;
}

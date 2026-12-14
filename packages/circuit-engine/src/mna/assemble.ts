import { GROUND_NODE } from '../compile/circuit.ts';
import type { Circuit, Element, ElementId, NodeId } from '../compile/circuit.ts';
import type { ElementType } from '../model/elements.ts';

/**
 * Modified Nodal Analysis for DC (docs/03-circuit-engine.md section 7).
 *
 * Unknowns, in order: the voltage of every node except ground, then one branch current for
 * each element that needs one (voltage sources, inductors, shorts, closed switches,
 * controlled voltage sources, op-amp outputs, ideal amplifiers).
 *
 * Equations: Kirchhoff's current law at each non-ground node (currents leaving the node sum
 * to zero), then one constraint per branch unknown.
 *
 * Sign convention: an element's terminal current is the current flowing INTO that terminal.
 * For a branch unknown it is the current into the element's first terminal.
 */

/** Element types DC analysis can solve now. Others are reported as unsupported. */
export const DC_SUPPORTED_TYPES: ReadonlySet<ElementType> = new Set<ElementType>([
  'resistor',
  'capacitor',
  'inductor',
  'dc_voltage',
  'dc_current',
  'ac_voltage',
  'ac_current',
  'short',
  'switch',
  'vcvs',
  'vccs',
  'ccvs',
  'cccs',
  'opamp_ideal',
  'amplifier_ideal',
  'coupled_inductors',
]);

export type Unknown = { kind: 'node'; node: NodeId } | { kind: 'branch'; key: string };

export interface MnaSystem {
  size: number;
  /** Row-major size x size. */
  a: Float64Array;
  b: Float64Array;
  unknowns: Unknown[];
  nodeIndex: ReadonlyMap<NodeId, number>;
  /** Branch key to unknown index. Keys are element ids, or `id:1` and `id:2` for coupled inductors. */
  branchIndex: ReadonlyMap<string, number>;
}

export function unknownName(unknown: Unknown): string {
  return unknown.kind === 'node' ? `V(${unknown.node})` : `I(${unknown.key})`;
}

/** Value of an independent source in a DC analysis. AC sources contribute their DC offset only. */
export function dcValue(element: Element): number {
  switch (element.type) {
    case 'dc_voltage':
      return num(element, 'voltage');
    case 'dc_current':
      return num(element, 'current');
    case 'ac_voltage':
    case 'ac_current':
      return element.params['dcOffset'] === undefined ? 0 : num(element, 'dcOffset');
    default:
      return 0;
  }
}

function num(element: Element, key: string): number {
  const value = element.params[key];
  if (typeof value !== 'number') throw new Error(`${element.id} has no numeric parameter "${key}"`);
  return value;
}

/** Keys of the branch unknowns an element needs, in order. Empty for elements without any. */
export function branchKeys(element: Element): string[] {
  switch (element.type) {
    case 'dc_voltage':
    case 'ac_voltage':
    case 'inductor':
    case 'short':
    case 'vcvs':
    case 'ccvs':
    case 'opamp_ideal':
    case 'amplifier_ideal':
      return [element.id];
    case 'switch':
      return element.params['closed'] === true ? [element.id] : [];
    case 'coupled_inductors':
      return [`${element.id}:1`, `${element.id}:2`];
    default:
      return [];
  }
}

/** A linear expression `constant + sum(coefficient * unknown[index])`. */
export interface LinearExpression {
  terms: { index: number; coefficient: number }[];
  constant: number;
}

export function assembleDC(circuit: Circuit): MnaSystem {
  const unknowns: Unknown[] = [];
  const nodeIndex = new Map<NodeId, number>();
  for (const node of circuit.nodes) {
    if (node === GROUND_NODE) continue;
    nodeIndex.set(node, unknowns.length);
    unknowns.push({ kind: 'node', node });
  }
  const branchIndex = new Map<string, number>();
  for (const element of circuit.elements) {
    for (const key of branchKeys(element)) {
      branchIndex.set(key, unknowns.length);
      unknowns.push({ kind: 'branch', key });
    }
  }

  const size = unknowns.length;
  const a = new Float64Array(size * size);
  const b = new Float64Array(size);
  const byId = new Map(circuit.elements.map((e) => [e.id, e]));

  /** Index of a node's unknown, or -1 for ground. */
  const v = (node: NodeId | undefined): number => {
    if (node === undefined) throw new Error('Element is missing a terminal');
    return node === GROUND_NODE ? -1 : (nodeIndex.get(node) ?? -1);
  };
  const add = (row: number, column: number, value: number): void => {
    if (row >= 0 && column >= 0) a[row * size + column] = a[row * size + column]! + value;
  };
  const rhs = (row: number, value: number): void => {
    if (row >= 0) b[row] = b[row]! + value;
  };
  const n = (element: Element, terminal: string): number => v(element.nodes[terminal]);

  /** Current through a controlling element, from its first terminal to its second. */
  const controllerCurrent = (id: ElementId): LinearExpression => {
    const c = byId.get(id);
    if (c === undefined) throw new Error(`Controller ${id} does not exist`);
    switch (c.type) {
      case 'resistor': {
        const g = 1 / num(c, 'resistance');
        return {
          terms: [
            { index: n(c, 'A'), coefficient: g },
            { index: n(c, 'B'), coefficient: -g },
          ].filter((t) => t.index >= 0),
          constant: 0,
        };
      }
      case 'capacitor':
        return { terms: [], constant: 0 };
      case 'dc_current':
      case 'ac_current':
        return { terms: [], constant: dcValue(c) };
      case 'switch':
        return c.params['closed'] === true
          ? { terms: [{ index: branchIndex.get(c.id)!, coefficient: 1 }], constant: 0 }
          : { terms: [], constant: 0 };
      default:
        return { terms: [{ index: branchIndex.get(c.id)!, coefficient: 1 }], constant: 0 };
    }
  };

  /** Stamp a voltage constraint V(p) - V(q) = value on branch row k, with its KCL columns. */
  const voltageBranch = (k: number, p: number, q: number, value: number): void => {
    add(p, k, 1);
    add(q, k, -1);
    add(k, p, 1);
    add(k, q, -1);
    rhs(k, value);
  };

  for (const element of circuit.elements) {
    const k = branchIndex.get(element.id);
    switch (element.type) {
      case 'resistor': {
        const g = 1 / num(element, 'resistance');
        const p = n(element, 'A');
        const q = n(element, 'B');
        add(p, p, g);
        add(q, q, g);
        add(p, q, -g);
        add(q, p, -g);
        break;
      }
      case 'capacitor':
        break; // open circuit at DC
      case 'dc_voltage':
      case 'ac_voltage':
        voltageBranch(k!, n(element, 'P'), n(element, 'N'), dcValue(element));
        break;
      case 'inductor':
      case 'short':
        voltageBranch(k!, n(element, 'A'), n(element, 'B'), 0);
        break;
      case 'switch':
        if (k !== undefined) voltageBranch(k, n(element, 'A'), n(element, 'B'), 0);
        break;
      case 'coupled_inductors':
        voltageBranch(branchIndex.get(`${element.id}:1`)!, n(element, 'A1'), n(element, 'B1'), 0);
        voltageBranch(branchIndex.get(`${element.id}:2`)!, n(element, 'A2'), n(element, 'B2'), 0);
        break;
      case 'dc_current':
      case 'ac_current': {
        const value = dcValue(element);
        rhs(n(element, 'A'), -value);
        rhs(n(element, 'B'), value);
        break;
      }
      case 'vcvs': {
        const mu = num(element, 'gain');
        voltageBranch(k!, n(element, 'P'), n(element, 'N'), 0);
        add(k!, n(element, 'CP'), -mu);
        add(k!, n(element, 'CN'), mu);
        break;
      }
      case 'vccs': {
        const gm = num(element, 'transconductance');
        const p = n(element, 'P');
        const q = n(element, 'N');
        const cp = n(element, 'CP');
        const cn = n(element, 'CN');
        add(p, cp, gm);
        add(p, cn, -gm);
        add(q, cp, -gm);
        add(q, cn, gm);
        break;
      }
      case 'ccvs': {
        const r = num(element, 'transresistance');
        voltageBranch(k!, n(element, 'P'), n(element, 'N'), 0);
        const control = controllerCurrent(element.control!.elementId);
        for (const term of control.terms) add(k!, term.index, -r * term.coefficient);
        rhs(k!, r * control.constant);
        break;
      }
      case 'cccs': {
        const beta = num(element, 'gain');
        const control = controllerCurrent(element.control!.elementId);
        const from = n(element, 'A');
        const to = n(element, 'B');
        for (const term of control.terms) {
          add(from, term.index, beta * term.coefficient);
          add(to, term.index, -beta * term.coefficient);
        }
        rhs(from, -beta * control.constant);
        rhs(to, beta * control.constant);
        break;
      }
      case 'opamp_ideal': {
        // Nullor: the inputs are forced to the same voltage, the output supplies whatever current is needed.
        add(n(element, 'OUT'), k!, 1);
        add(k!, n(element, 'INP'), 1);
        add(k!, n(element, 'INN'), -1);
        break;
      }
      case 'amplifier_ideal': {
        const gain = num(element, 'gain');
        add(n(element, 'OUT'), k!, 1);
        add(k!, n(element, 'OUT'), 1);
        add(k!, n(element, 'IN'), -gain);
        break;
      }
      default:
        throw new Error(`${element.id} (${element.type}) is not supported by DC analysis`);
    }
  }

  return { size, a, b, unknowns, nodeIndex, branchIndex };
}

/**
 * Currents into each terminal of an element, from a solved system, for the element types
 * in `DC_SUPPORTED_TYPES`. Resistor current comes from its constitutive law, and every other
 * element's from its branch unknown or its defining equation.
 */
export function terminalCurrents(
  element: Element,
  system: MnaSystem,
  x: Float64Array,
  voltage: (node: NodeId) => number,
  controllerCurrentValue: (id: ElementId) => number,
): Record<string, number> {
  const branch = (key: string): number => x[system.branchIndex.get(key)!]!;
  const across = (a: string, b: string): number =>
    voltage(element.nodes[a]!) - voltage(element.nodes[b]!);
  switch (element.type) {
    case 'resistor': {
      const i = across('A', 'B') / num(element, 'resistance');
      return { A: i, B: -i };
    }
    case 'capacitor':
      return { A: 0, B: 0 };
    case 'inductor':
    case 'short': {
      const i = branch(element.id);
      return { A: i, B: -i };
    }
    case 'switch': {
      const i = element.params['closed'] === true ? branch(element.id) : 0;
      return { A: i, B: -i };
    }
    case 'dc_voltage':
    case 'ac_voltage': {
      const i = branch(element.id);
      return { P: i, N: -i };
    }
    case 'dc_current':
    case 'ac_current': {
      const i = dcValue(element);
      return { A: i, B: -i };
    }
    case 'vcvs':
    case 'ccvs': {
      const i = branch(element.id);
      return element.type === 'vcvs' ? { P: i, N: -i, CP: 0, CN: 0 } : { P: i, N: -i };
    }
    case 'vccs': {
      const i =
        num(element, 'transconductance') *
        (voltage(element.nodes['CP']!) - voltage(element.nodes['CN']!));
      return { P: i, N: -i, CP: 0, CN: 0 };
    }
    case 'cccs': {
      const i = num(element, 'gain') * controllerCurrentValue(element.control!.elementId);
      return { A: i, B: -i };
    }
    case 'opamp_ideal':
      return { INP: 0, INN: 0, OUT: branch(element.id) };
    case 'amplifier_ideal':
      return { IN: 0, OUT: branch(element.id) };
    case 'coupled_inductors': {
      const i1 = branch(`${element.id}:1`);
      const i2 = branch(`${element.id}:2`);
      return { A1: i1, B1: -i1, A2: i2, B2: -i2 };
    }
    default:
      throw new Error(`${element.id} (${element.type}) is not supported by DC analysis`);
  }
}

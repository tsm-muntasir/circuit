import { GROUND_NODE } from '../compile/circuit.ts';
import type { Circuit, Element, ElementId, NodeId } from '../compile/circuit.ts';
import { ZERO } from '../complex/complex.ts';
import type { Complex } from '../complex/complex.ts';
import type { ComplexMatrix, ComplexVector } from '../linalg/complexSolve.ts';
import type { ElementType } from '../model/elements.ts';
import type { Unknown } from './assemble.ts';

/**
 * Modified Nodal Analysis with complex coefficients, for AC (phasor) and transient analysis.
 *
 * It uses the unknowns of the DC assembler (every node voltage but ground, then one branch
 * current per branch element) with two differences. Every capacitor also gets a branch current,
 * so a capacitor's current is always an unknown. And what a capacitor or inductor does is not
 * fixed here: a `ReactivePolicy` supplies the relation, so one assembler serves the phasor
 * analysis at an angular frequency and each step of a time-domain integration.
 *
 * Sign convention is the engine's: an element's terminal current is the current INTO that terminal.
 */

/** Element types the linear assembler handles. */
export const LINEAR_SUPPORTED_TYPES: ReadonlySet<ElementType> = new Set<ElementType>([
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
  'transformer_ideal',
]);

/** `v * (V(A) - V(B)) + i * I = rhs`, where I is the current into terminal A. */
export interface BranchRelation {
  v: Complex;
  i: Complex;
  rhs: Complex;
}

/** One winding of a coupled pair: `v * V(winding) + self * I(winding) + mutual * I(other) = rhs`. */
export interface CoupledRow {
  v: Complex;
  self: Complex;
  mutual: Complex;
  rhs: Complex;
}

export interface ReactivePolicy {
  capacitor(element: Element): BranchRelation;
  inductor(element: Element): BranchRelation;
  coupled(element: Element): readonly [CoupledRow, CoupledRow];
  /** Value of a voltage source, `V(P) - V(N)`. Applies to `dc_voltage` and `ac_voltage`. */
  voltageSource(element: Element): Complex;
  /** Current into the first terminal of a current source. Applies to `dc_current` and `ac_current`. */
  currentSource(element: Element): Complex;
}

export interface LinearSystem {
  size: number;
  matrix: ComplexMatrix;
  b: ComplexVector;
  unknowns: Unknown[];
  nodeIndex: ReadonlyMap<NodeId, number>;
  /** Branch key to unknown index. Keys are element ids, or `id:1` and `id:2` for coupled inductors. */
  branchIndex: ReadonlyMap<string, number>;
}

/** Keys of the branch unknowns an element needs, in order. */
export function linearBranchKeys(element: Element): string[] {
  switch (element.type) {
    case 'dc_voltage':
    case 'ac_voltage':
    case 'capacitor':
    case 'inductor':
    case 'short':
    case 'vcvs':
    case 'ccvs':
    case 'opamp_ideal':
    case 'amplifier_ideal':
    case 'transformer_ideal':
      return [element.id];
    case 'switch':
      return element.params['closed'] === true ? [element.id] : [];
    case 'coupled_inductors':
      return [`${element.id}:1`, `${element.id}:2`];
    default:
      return [];
  }
}

function num(element: Element, key: string): number {
  const value = element.params[key];
  if (typeof value !== 'number') throw new Error(`${element.id} has no numeric parameter "${key}"`);
  return value;
}

interface ComplexTerm {
  index: number;
  coefficient: Complex;
}

export function assembleLinear(circuit: Circuit, policy: ReactivePolicy): LinearSystem {
  const unknowns: Unknown[] = [];
  const nodeIndex = new Map<NodeId, number>();
  for (const node of circuit.nodes) {
    if (node === GROUND_NODE) continue;
    nodeIndex.set(node, unknowns.length);
    unknowns.push({ kind: 'node', node });
  }
  const branchIndex = new Map<string, number>();
  for (const element of circuit.elements) {
    for (const key of linearBranchKeys(element)) {
      branchIndex.set(key, unknowns.length);
      unknowns.push({ kind: 'branch', key });
    }
  }

  const size = unknowns.length;
  const matrix: ComplexMatrix = {
    n: size,
    re: new Float64Array(size * size),
    im: new Float64Array(size * size),
  };
  const b: ComplexVector = { re: new Float64Array(size), im: new Float64Array(size) };
  const byId = new Map(circuit.elements.map((e) => [e.id, e]));

  const v = (node: NodeId | undefined): number => {
    if (node === undefined) throw new Error('Element is missing a terminal');
    return node === GROUND_NODE ? -1 : (nodeIndex.get(node) ?? -1);
  };
  const n = (element: Element, terminal: string): number => v(element.nodes[terminal]);
  const add = (row: number, column: number, c: Complex): void => {
    if (row < 0 || column < 0) return;
    matrix.re[row * size + column] = matrix.re[row * size + column]! + c.re;
    matrix.im[row * size + column] = matrix.im[row * size + column]! + c.im;
  };
  const addReal = (row: number, column: number, value: number): void =>
    add(row, column, { re: value, im: 0 });
  const rhs = (row: number, c: Complex): void => {
    if (row < 0) return;
    b.re[row] = b.re[row]! + c.re;
    b.im[row] = b.im[row]! + c.im;
  };
  const branch = (key: string): number => {
    const index = branchIndex.get(key);
    if (index === undefined) throw new Error(`No branch unknown for ${key}`);
    return index;
  };

  /** Current through a controlling element, from its first terminal to its second. */
  const controllerCurrent = (id: ElementId): { terms: ComplexTerm[]; constant: Complex } => {
    const c = byId.get(id);
    if (c === undefined) throw new Error(`Controller ${id} does not exist`);
    switch (c.type) {
      case 'resistor': {
        const g = 1 / num(c, 'resistance');
        return {
          terms: [
            { index: n(c, 'A'), coefficient: { re: g, im: 0 } },
            { index: n(c, 'B'), coefficient: { re: -g, im: 0 } },
          ].filter((t) => t.index >= 0),
          constant: ZERO,
        };
      }
      case 'dc_current':
      case 'ac_current':
        return { terms: [], constant: policy.currentSource(c) };
      case 'switch':
        return c.params['closed'] === true
          ? { terms: [{ index: branch(c.id), coefficient: { re: 1, im: 0 } }], constant: ZERO }
          : { terms: [], constant: ZERO };
      default:
        return {
          terms: [{ index: branch(c.id), coefficient: { re: 1, im: 0 } }],
          constant: ZERO,
        };
    }
  };

  /** KCL columns of a branch current flowing in at p and out at q. */
  const branchKcl = (k: number, p: number, q: number): void => {
    addReal(p, k, 1);
    addReal(q, k, -1);
  };
  /** Stamp V(p) - V(q) = value on branch row k, with its KCL columns. */
  const voltageBranch = (k: number, p: number, q: number, value: Complex): void => {
    branchKcl(k, p, q);
    addReal(k, p, 1);
    addReal(k, q, -1);
    rhs(k, value);
  };
  const relationBranch = (k: number, p: number, q: number, r: BranchRelation): void => {
    branchKcl(k, p, q);
    add(k, p, r.v);
    add(k, q, { re: -r.v.re, im: -r.v.im });
    add(k, k, r.i);
    rhs(k, r.rhs);
  };

  for (const element of circuit.elements) {
    const k = branchIndex.get(element.id);
    switch (element.type) {
      case 'resistor': {
        const g = 1 / num(element, 'resistance');
        const p = n(element, 'A');
        const q = n(element, 'B');
        addReal(p, p, g);
        addReal(q, q, g);
        addReal(p, q, -g);
        addReal(q, p, -g);
        break;
      }
      case 'capacitor':
        relationBranch(k!, n(element, 'A'), n(element, 'B'), policy.capacitor(element));
        break;
      case 'inductor':
        relationBranch(k!, n(element, 'A'), n(element, 'B'), policy.inductor(element));
        break;
      case 'dc_voltage':
      case 'ac_voltage':
        voltageBranch(k!, n(element, 'P'), n(element, 'N'), policy.voltageSource(element));
        break;
      case 'short':
        voltageBranch(k!, n(element, 'A'), n(element, 'B'), ZERO);
        break;
      case 'switch':
        if (k !== undefined) voltageBranch(k, n(element, 'A'), n(element, 'B'), ZERO);
        break;
      case 'coupled_inductors': {
        const [first, second] = policy.coupled(element);
        const k1 = branch(`${element.id}:1`);
        const k2 = branch(`${element.id}:2`);
        const windings = [
          { k: k1, other: k2, a: n(element, 'A1'), bb: n(element, 'B1'), row: first },
          { k: k2, other: k1, a: n(element, 'A2'), bb: n(element, 'B2'), row: second },
        ];
        for (const w of windings) {
          branchKcl(w.k, w.a, w.bb);
          add(w.k, w.a, w.row.v);
          add(w.k, w.bb, { re: -w.row.v.re, im: -w.row.v.im });
          add(w.k, w.k, w.row.self);
          add(w.k, w.other, w.row.mutual);
          rhs(w.k, w.row.rhs);
        }
        break;
      }
      case 'transformer_ideal': {
        // V(P1) - V(P2) = N * (V(S1) - V(S2)), and N * I(P1) + I(S1) = 0 (no power is stored or lost).
        // The branch unknown is the secondary current into S1.
        const ratio = num(element, 'turnsRatio');
        const p1 = n(element, 'P1');
        const p2 = n(element, 'P2');
        const s1 = n(element, 'S1');
        const s2 = n(element, 'S2');
        addReal(p1, k!, -1 / ratio);
        addReal(p2, k!, 1 / ratio);
        addReal(s1, k!, 1);
        addReal(s2, k!, -1);
        addReal(k!, p1, 1);
        addReal(k!, p2, -1);
        addReal(k!, s1, -ratio);
        addReal(k!, s2, ratio);
        break;
      }
      case 'dc_current':
      case 'ac_current': {
        const value = policy.currentSource(element);
        rhs(n(element, 'A'), { re: -value.re, im: -value.im });
        rhs(n(element, 'B'), value);
        break;
      }
      case 'vcvs': {
        const mu = num(element, 'gain');
        voltageBranch(k!, n(element, 'P'), n(element, 'N'), ZERO);
        addReal(k!, n(element, 'CP'), -mu);
        addReal(k!, n(element, 'CN'), mu);
        break;
      }
      case 'vccs': {
        const gm = num(element, 'transconductance');
        const p = n(element, 'P');
        const q = n(element, 'N');
        const cp = n(element, 'CP');
        const cn = n(element, 'CN');
        addReal(p, cp, gm);
        addReal(p, cn, -gm);
        addReal(q, cp, -gm);
        addReal(q, cn, gm);
        break;
      }
      case 'ccvs': {
        const r = num(element, 'transresistance');
        voltageBranch(k!, n(element, 'P'), n(element, 'N'), ZERO);
        const control = controllerCurrent(element.control!.elementId);
        for (const term of control.terms) {
          add(k!, term.index, { re: -r * term.coefficient.re, im: -r * term.coefficient.im });
        }
        rhs(k!, { re: r * control.constant.re, im: r * control.constant.im });
        break;
      }
      case 'cccs': {
        const beta = num(element, 'gain');
        const control = controllerCurrent(element.control!.elementId);
        const from = n(element, 'A');
        const to = n(element, 'B');
        for (const term of control.terms) {
          const c = { re: beta * term.coefficient.re, im: beta * term.coefficient.im };
          add(from, term.index, c);
          add(to, term.index, { re: -c.re, im: -c.im });
        }
        const constant = { re: beta * control.constant.re, im: beta * control.constant.im };
        rhs(from, { re: -constant.re, im: -constant.im });
        rhs(to, constant);
        break;
      }
      case 'opamp_ideal':
        addReal(n(element, 'OUT'), k!, 1);
        addReal(k!, n(element, 'INP'), 1);
        addReal(k!, n(element, 'INN'), -1);
        break;
      case 'amplifier_ideal':
        addReal(n(element, 'OUT'), k!, 1);
        addReal(k!, n(element, 'OUT'), 1);
        addReal(k!, n(element, 'IN'), -num(element, 'gain'));
        break;
      default:
        throw new Error(`${element.id} (${element.type}) is not supported by the linear assembler`);
    }
  }

  return { size, matrix, b, unknowns, nodeIndex, branchIndex };
}

const c = (re: number, im = 0): Complex => ({ re, im });

/**
 * Currents into each terminal of an element, from a solved system.
 * `branch` reads a branch unknown, `voltage` a node voltage, and `controllerValue` the current
 * (first terminal into the element) of another element.
 */
export function linearTerminalCurrents(
  element: Element,
  read: {
    branch: (key: string) => Complex;
    voltage: (node: NodeId) => Complex;
    controllerValue: (id: ElementId) => Complex;
  },
  policy: ReactivePolicy,
): Record<string, Complex> {
  const across = (a: string, b: string): Complex => {
    const va = read.voltage(element.nodes[a]!);
    const vb = read.voltage(element.nodes[b]!);
    return c(va.re - vb.re, va.im - vb.im);
  };
  const pair = (first: string, second: string, i: Complex): Record<string, Complex> => ({
    [first]: i,
    [second]: c(-i.re, -i.im),
  });
  switch (element.type) {
    case 'resistor': {
      const g = 1 / num(element, 'resistance');
      const v = across('A', 'B');
      return pair('A', 'B', c(v.re * g, v.im * g));
    }
    case 'capacitor':
    case 'inductor':
    case 'short':
      return pair('A', 'B', read.branch(element.id));
    case 'switch':
      return pair('A', 'B', element.params['closed'] === true ? read.branch(element.id) : ZERO);
    case 'dc_voltage':
    case 'ac_voltage':
      return pair('P', 'N', read.branch(element.id));
    case 'dc_current':
    case 'ac_current':
      return pair('A', 'B', policy.currentSource(element));
    case 'vcvs':
      return { ...pair('P', 'N', read.branch(element.id)), CP: ZERO, CN: ZERO };
    case 'ccvs':
      return pair('P', 'N', read.branch(element.id));
    case 'vccs': {
      const gm = num(element, 'transconductance');
      const v = across('CP', 'CN');
      return { ...pair('P', 'N', c(gm * v.re, gm * v.im)), CP: ZERO, CN: ZERO };
    }
    case 'cccs': {
      const beta = num(element, 'gain');
      const i = read.controllerValue(element.control!.elementId);
      return pair('A', 'B', c(beta * i.re, beta * i.im));
    }
    case 'opamp_ideal':
      return { INP: ZERO, INN: ZERO, OUT: read.branch(element.id) };
    case 'amplifier_ideal':
      return { IN: ZERO, OUT: read.branch(element.id) };
    case 'coupled_inductors':
      return {
        ...pair('A1', 'B1', read.branch(`${element.id}:1`)),
        ...pair('A2', 'B2', read.branch(`${element.id}:2`)),
      };
    case 'transformer_ideal': {
      const ratio = num(element, 'turnsRatio');
      const i2 = read.branch(element.id);
      const i1 = c(-i2.re / ratio, -i2.im / ratio);
      return { ...pair('P1', 'P2', i1), ...pair('S1', 'S2', i2) };
    }
    default:
      throw new Error(`${element.id} (${element.type}) is not supported by the linear assembler`);
  }
}

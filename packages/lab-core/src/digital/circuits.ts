import { addGate } from './instance.ts';
import type { Simulator, NetId } from './kernel.ts';

/**
 * Circuits built of gates in the event-driven simulator (docs/DIGITAL_LAB.md section 5): the adders and subtractors, the latches
 * and the flip-flop made of them, the multiplexer and decoder, and the gates made of one kind of gate. They are what the
 * experiments build in the breadboard, written as netlists, so that the circuit and the delays of its gates can be run and
 * compared with its truth table without a bench. The gates have the delays of the data sheet times `scale`.
 */

export interface Build {
  sim: Simulator;
  scale?: number;
}

const net = (b: Build, name: string): NetId => b.sim.addNet(name);
const gate = (
  b: Build,
  op: Parameters<typeof addGate>[1],
  inputs: NetId[],
  output: NetId,
  name?: string,
): void => {
  addGate(b.sim, op, inputs, output, { scale: b.scale ?? 1, ...(name !== undefined && { name }) });
};

/** The half adder: sum = A xor B, carry = A and B. */
export function halfAdder(b: Build, a: NetId, x: NetId, sum: NetId, carry: NetId): void {
  gate(b, 'XOR', [a, x], sum, 'half-adder sum');
  gate(b, 'AND', [a, x], carry, 'half-adder carry');
}

/** The full adder of two half adders and an OR gate. */
export function fullAdder(b: Build, a: NetId, x: NetId, cin: NetId, sum: NetId, cout: NetId): void {
  const s1 = net(b, 'fa.s1');
  const c1 = net(b, 'fa.c1');
  const c2 = net(b, 'fa.c2');
  halfAdder(b, a, x, s1, c1);
  halfAdder(b, s1, cin, sum, c2);
  gate(b, 'OR', [c1, c2], cout, 'full-adder carry');
}

/** The half subtractor: difference = A xor B, borrow = (not A) and B. */
export function halfSubtractor(b: Build, a: NetId, x: NetId, diff: NetId, borrow: NetId): void {
  const na = net(b, 'hs.na');
  gate(b, 'NOT', [a], na);
  gate(b, 'XOR', [a, x], diff, 'half-subtractor difference');
  gate(b, 'AND', [na, x], borrow, 'half-subtractor borrow');
}

/** The full subtractor of two half subtractors and an OR gate: A - B - borrow in. */
export function fullSubtractor(
  b: Build,
  a: NetId,
  x: NetId,
  bin: NetId,
  diff: NetId,
  bout: NetId,
): void {
  const d1 = net(b, 'fs.d1');
  const b1 = net(b, 'fs.b1');
  const b2 = net(b, 'fs.b2');
  halfSubtractor(b, a, x, d1, b1);
  halfSubtractor(b, d1, bin, diff, b2);
  gate(b, 'OR', [b1, b2], bout, 'full-subtractor borrow');
}

/** The SR latch of two cross-coupled NOR gates: Q set by S high, cleared by R high, S = R = 1 forbidden. */
export function srLatchNor(b: Build, s: NetId, r: NetId, q: NetId, qn: NetId): void {
  gate(b, 'NOR', [r, qn], q, 'latch Q');
  gate(b, 'NOR', [s, q], qn, 'latch Q-bar');
}

/** The SR latch of two cross-coupled NAND gates, with active-low inputs: S-bar low sets, R-bar low clears. */
export function srLatchNand(b: Build, sn: NetId, rn: NetId, q: NetId, qn: NetId): void {
  gate(b, 'NAND', [sn, qn], q, 'latch Q');
  gate(b, 'NAND', [rn, q], qn, 'latch Q-bar');
}

/** The gated D latch: transparent while the enable is high, holding while it is low. */
export function dLatch(b: Build, d: NetId, enable: NetId, q: NetId, qn: NetId): void {
  const nd = net(b, 'dl.nd');
  const sn = net(b, 'dl.sn');
  const rn = net(b, 'dl.rn');
  gate(b, 'NOT', [d], nd);
  gate(b, 'NAND', [d, enable], sn);
  gate(b, 'NAND', [nd, enable], rn);
  srLatchNand(b, sn, rn, q, qn);
}

/** The D flip-flop of two D latches, the first open while the clock is low and the second while it is high: it takes D on the rise. */
export function masterSlave(b: Build, d: NetId, clk: NetId, q: NetId, qn: NetId): void {
  const nclk = net(b, 'ms.nclk');
  const mq = net(b, 'ms.mq');
  const mqn = net(b, 'ms.mqn');
  gate(b, 'NOT', [clk], nclk);
  dLatch(b, d, nclk, mq, mqn);
  dLatch(b, mq, clk, q, qn);
}

/** The multiplexer of two inputs: Y = (A and not S) or (B and S). */
export function mux2(b: Build, a: NetId, x: NetId, s: NetId, y: NetId): void {
  const ns = net(b, 'mx.ns');
  const t0 = net(b, 'mx.t0');
  const t1 = net(b, 'mx.t1');
  gate(b, 'NOT', [s], ns);
  gate(b, 'AND', [a, ns], t0);
  gate(b, 'AND', [x, s], t1);
  gate(b, 'OR', [t0, t1], y);
}

/** The decoder of two lines to four, with an enable: output k is high when the input is k and the enable is high. */
export function decoder24(b: Build, a0: NetId, a1: NetId, enable: NetId, y: NetId[]): void {
  const n0 = net(b, 'dc.n0');
  const n1 = net(b, 'dc.n1');
  gate(b, 'NOT', [a0], n0);
  gate(b, 'NOT', [a1], n1);
  const inputs: [NetId, NetId][] = [
    [n0, n1],
    [a0, n1],
    [n0, a1],
    [a0, a1],
  ];
  inputs.forEach(([p, q], k) => gate(b, 'AND', [p, q, enable], y[k]!));
}

/** NOT, AND, OR made of NAND gates only. */
export function nandOnly(b: Build, kind: 'NOT' | 'AND' | 'OR', inputs: NetId[], out: NetId): void {
  if (kind === 'NOT') {
    gate(b, 'NAND', [inputs[0]!, inputs[0]!], out);
  } else if (kind === 'AND') {
    const t = net(b, 'n.t');
    gate(b, 'NAND', [inputs[0]!, inputs[1]!], t);
    gate(b, 'NAND', [t, t], out);
  } else {
    const a = net(b, 'n.a');
    const c = net(b, 'n.c');
    gate(b, 'NAND', [inputs[0]!, inputs[0]!], a);
    gate(b, 'NAND', [inputs[1]!, inputs[1]!], c);
    gate(b, 'NAND', [a, c], out);
  }
}

/** NOT, AND, OR made of NOR gates only. */
export function norOnly(b: Build, kind: 'NOT' | 'AND' | 'OR', inputs: NetId[], out: NetId): void {
  if (kind === 'NOT') {
    gate(b, 'NOR', [inputs[0]!, inputs[0]!], out);
  } else if (kind === 'OR') {
    const t = net(b, 'r.t');
    gate(b, 'NOR', [inputs[0]!, inputs[1]!], t);
    gate(b, 'NOR', [t, t], out);
  } else {
    const a = net(b, 'r.a');
    const c = net(b, 'r.c');
    gate(b, 'NOR', [inputs[0]!, inputs[0]!], a);
    gate(b, 'NOR', [inputs[1]!, inputs[1]!], c);
    gate(b, 'NOR', [a, c], out);
  }
}

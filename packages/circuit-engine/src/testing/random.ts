import type { Element } from '../compile/circuit.ts';
import { I, R, V } from './netlist.ts';

/** Repeatable pseudo-random numbers, so a failure can be reproduced from its seed. */
export function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export interface RandomNetwork {
  elements: Element[];
  nodes: string[];
}

/**
 * A connected random resistor network: a spanning tree to ground plus extra resistors,
 * one voltage source from node n1 to ground and one current source between two nodes.
 */
export function randomNetwork(seed: number, size: number): RandomNetwork {
  const next = rng(seed);
  const nodes = ['0', ...Array.from({ length: size }, (_, i) => `n${i + 1}`)];
  const elements: Element[] = [];
  const resistance = (): number => 10 ** (next() * 4); // 1 ohm to 10 kohm
  for (let i = 1; i < nodes.length; i += 1) {
    const parent = nodes[Math.floor(next() * i)]!;
    elements.push(R(`Rt${i}`, nodes[i]!, parent, resistance()));
  }
  const extra = Math.floor(size * 1.5);
  for (let e = 0; e < extra; e += 1) {
    const a = nodes[Math.floor(next() * nodes.length)]!;
    const b = nodes[Math.floor(next() * nodes.length)]!;
    if (a !== b) elements.push(R(`Rx${e}`, a, b, resistance()));
  }
  elements.push(V('Vs', 'n1', '0', 1 + next() * 20));
  const a = nodes[1 + Math.floor(next() * size)]!;
  const b = nodes[Math.floor(next() * nodes.length)]!;
  if (a !== b) elements.push(I('Is', b, a, (next() - 0.5) * 0.01));
  return { elements, nodes };
}

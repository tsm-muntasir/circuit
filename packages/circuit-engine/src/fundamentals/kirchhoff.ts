import type { DCSolved } from '../analysis/types.ts';
import type { Circuit, NodeId } from '../compile/circuit.ts';
import { texQuantity, textQuantity } from '../trace/latex.ts';
import type { Step } from '../trace/types.ts';
import { NOISE_FLOOR, TOLERANCE, checkRelative, makeReport } from '../verify/report.ts';
import { ENGINE_VERSION } from '../version.ts';
import { failedFundamental } from './failure.ts';
import type { FundamentalResult } from './types.ts';

/**
 * Kirchhoff's current law at a node of a solved circuit: tabulate the current leaving the
 * node into every terminal connected to it, and show that they sum to zero.
 */
export function kclAtNode(circuit: Circuit, solved: DCSolved, node: NodeId): FundamentalResult {
  if (!circuit.nodes.includes(node))
    return failedFundamental('kcl', [`Node "${node}" does not exist.`]);

  const entries: { label: string; current: number }[] = [];
  for (const element of circuit.elements) {
    for (const [terminal, at] of Object.entries(element.nodes)) {
      if (at !== node) continue;
      entries.push({
        label: `${element.id}.${terminal}`,
        current: solved.elements[element.id]!.terminalCurrents[terminal] ?? 0,
      });
    }
  }
  const total = entries.reduce((sum, e) => sum + e.current, 0);
  const scale = entries.reduce((sum, e) => sum + Math.abs(e.current), 0);
  const largest = Math.max(
    NOISE_FLOOR,
    ...Object.values(solved.elements).flatMap((e) =>
      Object.values(e.terminalCurrents).map(Math.abs),
    ),
  );
  const noise = Math.max(NOISE_FLOOR, 1e-12 * largest);
  const error = Math.abs(total) <= noise || scale === 0 ? 0 : Math.abs(total) / scale;

  const steps: Step[] = [
    {
      id: 'law',
      kind: 'identify',
      title: "Kirchhoff's current law",
      text: `The currents leaving node ${node} into the parts connected to it add up to zero. A positive value means current flows out of the node into that part.`,
    },
    {
      id: 'table',
      kind: 'equation',
      title: `Currents at node ${node}`,
      text:
        entries.map((e) => `${e.label}: ${textQuantity(e.current, 'A')}`).join('; ') +
        `. Sum = ${textQuantity(total, 'A')}.`,
      latex: [
        entries.map((e) => texQuantity(e.current, 'A')).join(' + ') +
          ` = ${texQuantity(Math.abs(total) <= noise ? 0 : total, 'A')}`,
      ],
      highlight: { nodeIds: [node] },
    },
  ];
  return {
    status: 'ok',
    topic: 'kcl',
    answer: { sum: { value: Math.abs(total) <= noise ? 0 : total, unit: 'A' } },
    steps,
    verification: makeReport([
      checkRelative('kcl', `The currents at node ${node} sum to zero`, error, TOLERANCE.kcl),
    ]),
    engineVersion: ENGINE_VERSION,
  };
}

/**
 * Kirchhoff's voltage law around a closed path of nodes, given in order, for example
 * `['n1', 'n2', '0', 'n1']`. The path must end where it started. Each step is the voltage
 * drop between two consecutive nodes, and the drops sum to zero.
 */
export function kvlAroundLoop(
  circuit: Circuit,
  solved: DCSolved,
  loop: readonly NodeId[],
): FundamentalResult {
  if (loop.length < 3 || loop[0] !== loop[loop.length - 1]) {
    return failedFundamental('kvl', [
      'Give a closed path of nodes that ends where it starts, for example n1, n2, 0, n1.',
    ]);
  }
  const missing = loop.filter((n) => !circuit.nodes.includes(n));
  if (missing.length > 0) return failedFundamental('kvl', [`Node "${missing[0]}" does not exist.`]);

  const drops: { from: NodeId; to: NodeId; drop: number; via: string }[] = [];
  for (let k = 0; k < loop.length - 1; k += 1) {
    const from = loop[k]!;
    const to = loop[k + 1]!;
    const via = circuit.elements.find((e) => {
      const ends = new Set(Object.values(e.nodes));
      return ends.has(from) && ends.has(to);
    });
    if (via === undefined)
      return failedFundamental('kvl', [`No part connects node ${from} to node ${to}.`]);
    drops.push({
      from,
      to,
      drop: solved.nodeVoltages[from]! - solved.nodeVoltages[to]!,
      via: via.id,
    });
  }
  const total = drops.reduce((sum, d) => sum + d.drop, 0);
  const scale = drops.reduce((sum, d) => sum + Math.abs(d.drop), 0);
  const noise = Math.max(
    NOISE_FLOOR,
    1e-12 * Math.max(...Object.values(solved.nodeVoltages).map(Math.abs)),
  );
  const error = Math.abs(total) <= noise || scale === 0 ? 0 : Math.abs(total) / scale;

  return {
    status: 'ok',
    topic: 'kvl',
    answer: { sum: { value: Math.abs(total) <= noise ? 0 : total, unit: 'V' } },
    steps: [
      {
        id: 'law',
        kind: 'identify',
        title: "Kirchhoff's voltage law",
        text: 'Going once around any closed path, the voltage drops add up to zero. The drop from node a to node b through a part is V(a) − V(b).',
      },
      {
        id: 'table',
        kind: 'equation',
        title: `Drops around ${loop.join(' → ')}`,
        text:
          drops
            .map((d) => `${d.from} → ${d.to} (${d.via}): ${textQuantity(d.drop, 'V')}`)
            .join('; ') + `. Sum = ${textQuantity(total, 'V')}.`,
        latex: [
          drops.map((d) => texQuantity(d.drop, 'V')).join(' + ') +
            ` = ${texQuantity(Math.abs(total) <= noise ? 0 : total, 'V')}`,
        ],
        highlight: { nodeIds: [...new Set(loop)], elementIds: drops.map((d) => d.via) },
      },
    ],
    verification: makeReport([
      checkRelative('kvl', 'The voltage drops around the path sum to zero', error, TOLERANCE.kcl),
    ]),
    engineVersion: ENGINE_VERSION,
  };
}

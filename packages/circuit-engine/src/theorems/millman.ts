import type { Circuit, Element, ElementId, NodeId } from '../compile/circuit.ts';
import { GROUND_NODE } from '../compile/circuit.ts';
import { solveDC } from '../analysis/dc.ts';
import { dcValue } from '../mna/assemble.ts';
import { texQuantity, textQuantity } from '../trace/latex.ts';
import type { Step } from '../trace/types.ts';
import { NOISE_FLOOR, TOLERANCE, checkRelative, makeReport } from '../verify/report.ts';
import { ENGINE_VERSION } from '../version.ts';
import { theveninEquivalent } from './equivalents.ts';
import { analysePort } from './port.ts';
import { refuseTheorem } from './refusal.ts';
import type { TheoremResult } from './types.ts';

export interface MillmanRequest {
  /** The two nodes the parallel branches share. `V = V(positive) - V(negative)`. */
  positive: NodeId;
  negative: NodeId;
}

interface Branch {
  elements: Element[];
  /** Voltage the branch alone would raise at `positive` relative to `negative`. */
  emf: number;
  resistance: number;
  /** Current a current-source branch pushes into `positive`. */
  injected: number;
  kind: 'resistive' | 'current';
}

function relative(a: number, b: number): number {
  const scale = Math.max(Math.abs(a), Math.abs(b));
  return scale <= NOISE_FLOOR ? 0 : Math.abs(a - b) / scale;
}

const FIRST_SECOND: Record<string, [string, string]> = {
  resistor: ['A', 'B'],
  dc_voltage: ['N', 'P'], // listed as (entry, exit) when walking from low to high
  ac_voltage: ['N', 'P'],
  dc_current: ['A', 'B'],
  ac_current: ['A', 'B'],
};

/**
 * Millman's theorem: parallel branches between two nodes, each a voltage source in series with a
 * resistance (or a current source, or just a resistance), combine into one equivalent source:
 * V = (sum of E/R + sum of I) / (sum of 1/R) and R = 1 / (sum of 1/R).
 *
 * The result is verified by finding the Thevenin equivalent of the branches alone with the MNA
 * solver and, when nothing else touches the two nodes, by the voltage in the full circuit.
 */
export function solveMillman(circuit: Circuit, request: MillmanRequest): TheoremResult {
  const { positive, negative } = request;
  const reasons: string[] = [];
  for (const node of [positive, negative])
    if (!circuit.nodes.includes(node)) reasons.push(`The node "${node}" does not exist.`);
  if (positive === negative) reasons.push('The two nodes are the same.');
  if (reasons.length > 0) return refuseTheorem('millman', 'not_applicable', reasons);

  const attached = (node: NodeId): { element: Element; terminal: string }[] =>
    circuit.elements.flatMap((element) =>
      Object.entries(element.nodes)
        .filter(([, n]) => n === node)
        .map(([terminal]) => ({ element, terminal })),
    );

  // Follow each element that touches `negative` until it reaches `positive`. Parts that do not
  // lead there (the rest of the circuit, attached at the same node) are not part of the group.
  const branches: Branch[] = [];
  const used = new Set<ElementId>();
  const skipped = new Set<ElementId>();
  for (const start of attached(negative)) {
    if (used.has(start.element.id)) continue;
    const chain: { element: Element; from: NodeId; to: NodeId }[] = [];
    let current = start;
    let at = negative;
    let valid = false;
    for (let guard = 0; guard < 1000; guard += 1) {
      if (FIRST_SECOND[current.element.type] === undefined) break;
      const ends = Object.values(current.element.nodes) as [NodeId, NodeId];
      const next = ends[0] === at ? ends[1] : ends[0];
      chain.push({ element: current.element, from: at, to: next });
      if (next === positive) {
        valid = true;
        break;
      }
      if (next === negative) break;
      const here = attached(next);
      if (here.length !== 2) break;
      current = here.find((h) => h.element !== current.element)!;
      at = next;
    }
    if (!valid) {
      skipped.add(start.element.id);
      continue;
    }
    for (const link of chain) used.add(link.element.id);

    let emf = 0;
    let resistance = 0;
    let injected = 0;
    let hasCurrent = false;
    for (const link of chain) {
      const e = link.element;
      if (e.type === 'resistor') resistance += e.params['resistance'] as number;
      else if (e.type === 'dc_voltage' || e.type === 'ac_voltage') {
        // Walking from low to high potential adds the source's voltage.
        emf += e.nodes['N'] === link.from ? dcValue(e) : -dcValue(e);
      } else {
        hasCurrent = true;
        // The source pushes current into its second terminal's node.
        injected += e.nodes['B'] === positive ? dcValue(e) : -dcValue(e);
      }
    }
    if (hasCurrent && chain.length > 1) {
      reasons.push(
        `${chain.map((c) => c.element.id).join(' and ')} include a current source in series with other parts. A current source can only be a branch by itself.`,
      );
      continue;
    }
    branches.push({
      elements: chain.map((c) => c.element),
      emf,
      resistance,
      injected,
      kind: hasCurrent ? 'current' : 'resistive',
    });
  }
  if (reasons.length > 0) return refuseTheorem('millman', 'not_applicable', reasons);
  if (branches.length === 0) {
    return refuseTheorem('millman', 'not_applicable', [
      `No series branch of resistors and independent sources connects ${negative} to ${positive}.`,
    ]);
  }
  const zero = branches.filter((b) => b.kind === 'resistive' && !(b.resistance > 0));
  if (zero.length > 0) {
    return refuseTheorem('millman', 'not_applicable', [
      `${zero.map((b) => b.elements.map((e) => e.id).join('+')).join(', ')} has no resistance, so it is an ideal voltage source across the nodes. Millman's theorem needs a resistance in every voltage-source branch.`,
    ]);
  }
  const resistive = branches.filter((b) => b.kind === 'resistive');
  if (resistive.length === 0)
    return refuseTheorem('millman', 'not_applicable', [
      'All the branches are current sources, so there is no resistance to combine.',
    ]);

  const conductance = resistive.reduce((sum, b) => sum + 1 / b.resistance, 0);
  const numerator =
    resistive.reduce((sum, b) => sum + b.emf / b.resistance, 0) +
    branches.reduce((sum, b) => sum + b.injected, 0);
  const vm = numerator / conductance;
  const rm = 1 / conductance;

  const steps: Step[] = [
    {
      id: 'branches',
      kind: 'identify',
      title: 'Identify the parallel branches',
      text: `Between ${negative} and ${positive} there ${branches.length === 1 ? 'is 1 branch' : `are ${branches.length} branches`}: ${branches
        .map((b) =>
          b.kind === 'current'
            ? `${b.elements[0]!.id} (current source, ${textQuantity(b.injected, 'A')} into ${positive})`
            : `${b.elements.map((e) => e.id).join(' + ')} (E = ${textQuantity(b.emf, 'V')}, R = ${textQuantity(b.resistance, 'Ω')})`,
        )
        .join('; ')}.`,
      highlight: {
        nodeIds: [positive, negative],
        elementIds: branches.flatMap((b) => b.elements.map((e) => e.id)),
      },
    },
    {
      id: 'voltage',
      kind: 'solve',
      title: 'Millman voltage',
      text: `V = (ΣE/R + ΣI) / (Σ1/R) = ${textQuantity(numerator, 'A')} / ${textQuantity(conductance, 'S')} = ${textQuantity(vm, 'V')}, measured as V(${positive}) − V(${negative}).`,
      latex: [
        `V_m = \\frac{${resistive.map((b) => `\\frac{${texQuantity(b.emf, 'V')}}{${texQuantity(b.resistance, 'Ω')}}`).join(' + ')}${
          branches.some((b) => b.injected !== 0)
            ? ` + ${texQuantity(
                branches.reduce((s, b) => s + b.injected, 0),
                'A',
              )}`
            : ''
        }}{${resistive.map((b) => `\\frac{1}{${texQuantity(b.resistance, 'Ω')}}`).join(' + ')}} = ${texQuantity(vm, 'V')}`,
      ],
      answer: { quantity: { value: vm, unit: 'V' }, relTol: 1e-3 },
    },
    {
      id: 'resistance',
      kind: 'solve',
      title: 'Millman resistance',
      text: `The branches are in parallel, so R = 1 / (Σ1/R) = ${textQuantity(rm, 'Ω')}.`,
      latex: [`R_m = \\frac{1}{\\sum 1/R_k} = ${texQuantity(rm, 'Ω')}`],
      answer: { quantity: { value: rm, unit: 'Ω' }, relTol: 1e-3 },
    },
  ];

  if (skipped.size > 0) {
    steps.push({
      id: 'others',
      kind: 'note',
      title: 'Other parts at these nodes',
      text: `${[...skipped].join(', ')} ${skipped.size === 1 ? 'is' : 'are'} also connected to ${negative} but ${skipped.size === 1 ? 'does' : 'do'} not form a branch to ${positive}, so ${skipped.size === 1 ? 'it is' : 'they are'} not part of the group.`,
    });
  }

  // Verification. Rebuild the branches alone with `negative` as ground and find their Thevenin equivalent.
  const members = new Set(branches.flatMap((b) => b.elements.map((e) => e.id)));
  const memberElements = circuit.elements.filter((e) => members.has(e.id));
  const rename = (n: NodeId): NodeId =>
    n === negative ? GROUND_NODE : n === GROUND_NODE ? 'orig0' : n;
  const sub: Circuit = {
    ...circuit,
    nodes: [
      ...new Set([
        GROUND_NODE,
        ...memberElements.flatMap((e) => Object.values(e.nodes).map(rename)),
      ]),
    ],
    elements: memberElements.map((e) => ({
      ...e,
      nodes: Object.fromEntries(Object.entries(e.nodes).map(([t, n]) => [t, rename(n)])),
    })),
    ports: [],
    sourceMap: {},
    nodeLabels: {},
  };
  const port = analysePort(sub, { positive: rename(positive), negative: GROUND_NODE });
  const checks = [];
  if (port.ok) {
    checks.push(
      checkRelative(
        'millman.vth',
        'Millman voltage equals the open-circuit voltage found by the MNA solver',
        relative(vm, port.analysis.vth),
        TOLERANCE.identity,
      ),
      checkRelative(
        'millman.rth',
        'Millman resistance equals the Thevenin resistance found by the MNA solver',
        relative(rm, port.analysis.rth),
        TOLERANCE.identity,
      ),
      checkRelative(
        'solves.verified',
        'The solves used passed their own verification',
        port.analysis.checks.every((c) => c.passed) ? 0 : 1,
        0,
      ),
    );
  } else {
    checks.push(
      checkRelative(
        'millman.vth',
        'The branches could be analysed by the MNA solver',
        1,
        0,
        port.reasons.join(' '),
      ),
    );
  }
  const outside = [...attached(positive), ...attached(negative)].filter(
    (a) => !members.has(a.element.id),
  );
  let wholeCircuit = false;
  if (outside.length === 0) {
    const full = solveDC(circuit);
    if (full.status === 'ok') {
      wholeCircuit = true;
      checks.push(
        checkRelative(
          'millman.full-circuit',
          `Millman voltage equals V(${positive}) − V(${negative}) in the full circuit`,
          relative(vm, full.nodeVoltages[positive]! - full.nodeVoltages[negative]!),
          TOLERANCE.identity,
        ),
      );
    }
  }
  const report = makeReport(checks);
  steps.push({
    id: 'verification',
    kind: 'check',
    title: 'Verification',
    text: report.verified
      ? `The branches alone give the same equivalent when solved by modified nodal analysis${wholeCircuit ? `, and V(${positive}) − V(${negative}) in the full circuit equals the Millman voltage` : `. Other parts also connect to these nodes, so ${textQuantity(vm, 'V')} in series with ${textQuantity(rm, 'Ω')} is the equivalent of the branches, not the final node voltage`}.`
      : `Verification FAILED: ${report.checks
          .filter((c) => !c.passed)
          .map((c) => c.label)
          .join('; ')}.`,
  });

  return {
    status: 'ok',
    theorem: 'millman',
    theory: {
      summary:
        "Millman's theorem: parallel branches between two nodes, each a voltage source with a series resistance, give a single equivalent: V = Σ(E/R) / Σ(1/R), with R = 1 / Σ(1/R). A current source adds its current to the top line.",
      formulasLatex: [
        'V_m = \\frac{\\sum E_k/R_k + \\sum I_k}{\\sum 1/R_k}',
        'R_m = \\frac{1}{\\sum 1/R_k}',
      ],
    },
    interpretation: `The ${branches.length} branches are equivalent to ${textQuantity(vm, 'V')} in series with ${textQuantity(rm, 'Ω')}, measured as V(${positive}) − V(${negative}).`,
    steps,
    answer: { Vm: { value: vm, unit: 'V' }, Rm: { value: rm, unit: 'Ω' } },
    equivalent: theveninEquivalent(vm, rm),
    verification: report,
    diagnostics: [],
    engineVersion: ENGINE_VERSION,
  };
}

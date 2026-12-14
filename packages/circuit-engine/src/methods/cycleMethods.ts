import { solveDC } from '../analysis/dc.ts';
import type { Circuit, ElementId } from '../compile/circuit.ts';
import { createDiagnostic } from '../diagnostics/diagnostics.ts';
import { dcValue } from '../mna/assemble.ts';
import { checkDcStructure } from '../structure/dc.ts';
import { texQuantity, textQuantity } from '../trace/latex.ts';
import type { Quantity, Step } from '../trace/types.ts';
import { NOISE_FLOOR, TOLERANCE, checkRelative, makeReport } from '../verify/report.ts';
import { ENGINE_VERSION } from '../version.ts';
import { addTerm, makeEquation, matrixLatex, solveEquations, tidy, toRecord } from './equations.ts';
import type { Equation } from './equations.ts';
import {
  CYCLE_METHOD_TYPES,
  buildEdges,
  cycleNodes,
  fundamentalCycles,
  loopCount,
  minimumCycleBasis,
  overusedEdges,
} from './graph.ts';
import type { BranchEdge, Cycle } from './graph.ts';
import type { EquationRecord, MethodId, MethodRefused, MethodResult } from './types.ts';

type CycleMethod = 'mesh' | 'loop' | 'branch';

function refuse(
  method: CycleMethod,
  status: MethodRefused['status'],
  reasons: string[],
  diagnostics = reasons.map((r) => createDiagnostic('E_THEOREM_NOT_APPLICABLE', r)),
): MethodRefused {
  return {
    status,
    method: method as MethodId,
    reasons,
    diagnostics,
    engineVersion: ENGINE_VERSION,
  };
}

const isCurrentSource = (type: string): boolean => type === 'dc_current' || type === 'ac_current';
const isVoltageSource = (type: string): boolean => type === 'dc_voltage' || type === 'ac_voltage';
const resistanceOf = (edge: BranchEdge): number => edge.element.params['resistance'] as number;

/** Setup shared by the three methods: the graph, and a refusal if the circuit does not suit them. */
function prepare(
  circuit: Circuit,
  method: CycleMethod,
): { edges: BranchEdge[]; ignored: string[] } | MethodRefused {
  const reasons: string[] = [];
  for (const element of circuit.elements) {
    if (!CYCLE_METHOD_TYPES.has(element.type)) {
      reasons.push(
        `${element.id} (${element.type}) is not supported by ${method} analysis yet. It handles resistors, independent sources, shorts and inductors.`,
      );
    }
  }
  if (reasons.length > 0) return refuse(method, 'not_applicable', reasons);
  const structural = checkDcStructure(circuit);
  if (structural.length > 0)
    return refuse(method, 'failed', ['The circuit cannot be solved.'], structural);
  const { edges, ignored } = buildEdges(circuit);
  if (edges.length === 0)
    return refuse(method, 'not_applicable', ['The circuit has no branches that carry current.']);
  return { edges, ignored: ignored.map((e) => e.id) };
}

/** For each edge, which cycles use it and in which direction. */
function edgeCycles(cycles: readonly Cycle[]): Map<number, { cycle: number; sign: 1 | -1 }[]> {
  const map = new Map<number, { cycle: number; sign: 1 | -1 }[]>();
  cycles.forEach((cycle, index) => {
    for (const c of cycle)
      map.set(c.edge, [...(map.get(c.edge) ?? []), { cycle: index, sign: c.sign }]);
  });
  return map;
}

interface Tracked extends Equation {
  members: Set<number>;
}

/**
 * Mesh analysis (planar circuits) and loop analysis (any circuit): unknown loop currents, KVL
 * around each loop. A current source has an unknown voltage across it. That is removed the way a
 * student does it: a source on only one loop fixes that loop's current and its KVL equation is
 * dropped. A source shared by two loops joins them into a supermesh, whose single KVL equation
 * is the sum of the two, so the unknown voltage cancels.
 */
function solveLoops(circuit: Circuit, method: 'mesh' | 'loop'): MethodResult {
  const prepared = prepare(circuit, method);
  if ('status' in prepared) return prepared;
  const { edges, ignored } = prepared;
  const name = method === 'mesh' ? 'mesh' : 'loop';
  const Name = method === 'mesh' ? 'Mesh' : 'Loop';

  const cycles = method === 'mesh' ? minimumCycleBasis(edges) : fundamentalCycles(edges);
  if (cycles.length !== loopCount(edges)) {
    return refuse(method, 'failed', ['Could not find a complete set of independent loops.']);
  }
  if (method === 'mesh') {
    const bad = overusedEdges(cycles);
    if (bad.length > 0) {
      return refuse(method, 'not_applicable', [
        `Mesh analysis needs a planar circuit (one that can be drawn without wires crossing). ${bad.map((i) => edges[i]!.element.id).join(', ')} would belong to more than two meshes. Use loop analysis instead.`,
      ]);
    }
  }

  const loopCurrent = (k: number): string => `i${k + 1}`;
  const sourceVoltage = (e: BranchEdge): string => `v:${e.element.id}`;
  const symbol = (u: string): string =>
    u.startsWith('v:') ? `v_{${u.slice(2)}}` : `i_{${u.slice(1)}}`;
  const membership = edgeCycles(cycles);

  const sources = edges.filter((e) => isCurrentSource(e.element.type));

  // KVL around each loop, with the voltage of each current source as an extra unknown.
  const kvl: Tracked[] = cycles.map((cycle, k) => {
    const eq = makeEquation(`${name}:${k + 1}`, 'kvl', `KVL around ${name} ${k + 1}`) as Tracked;
    eq.members = new Set([k]);
    for (const c of cycle) {
      const edge = edges[c.edge]!;
      const type = edge.element.type;
      if (type === 'resistor') {
        for (const m of membership.get(c.edge) ?? [])
          addTerm(eq, loopCurrent(m.cycle), c.sign * resistanceOf(edge) * m.sign);
      } else if (isVoltageSource(type)) {
        eq.rhs -= c.sign * dcValue(edge.element);
      } else if (isCurrentSource(type)) {
        addTerm(eq, sourceVoltage(edge), c.sign);
      }
    }
    return eq;
  });
  const constraints: Tracked[] = sources.map((edge) => {
    const eq = makeEquation(
      `source:${edge.element.id}`,
      'constraint',
      `${edge.element.id} fixes a current`,
    ) as Tracked;
    eq.members = new Set();
    for (const m of membership.get(edge.index) ?? []) addTerm(eq, loopCurrent(m.cycle), m.sign);
    eq.rhs = dcValue(edge.element);
    return eq;
  });

  // Remove each source voltage by dropping or combining the KVL equations that contain it.
  const steps: Step[] = [];
  let working: Tracked[] = [...kvl];
  for (const source of sources) {
    const variable = sourceVoltage(source);
    const containing = working.filter((e) => (e.coefficients.get(variable) ?? 0) !== 0);
    const id = source.element.id;
    if (containing.length === 0) continue;
    const others = working.filter((e) => !containing.includes(e));
    if (containing.length === 1) {
      const only = containing[0]!;
      const members = [...only.members].map((k) => k + 1).join(', ');
      steps.push({
        id: `drop-${id}`,
        kind: 'transform',
        title: `${id} is on ${name} ${members} only`,
        text: `The voltage across ${id} is unknown, and ${id} is on ${name} ${members} only, so the current in that ${name} is simply fixed by ${id}. The KVL equation for ${name} ${members} is not needed. It is replaced by ${id}'s current constraint.`,
        highlight: { elementIds: [id] },
      });
      working = others;
    } else {
      const [pivot, ...rest] = containing as [Tracked, ...Tracked[]];
      const pc = pivot.coefficients.get(variable)!;
      const combined = rest.map((other) => {
        const eq = makeEquation(
          `${name}:${[...new Set([...pivot.members, ...other.members])].map((k) => k + 1).join('+')}`,
          method === 'mesh' ? 'supermesh' : 'kvl',
          '',
        ) as Tracked;
        const factor = other.coefficients.get(variable)! / pc;
        for (const [u, c] of pivot.coefficients) addTerm(eq, u, -factor * c);
        for (const [u, c] of other.coefficients) addTerm(eq, u, c);
        eq.rhs = other.rhs - factor * pivot.rhs;
        eq.members = new Set([...pivot.members, ...other.members]);
        eq.coefficients.delete(variable);
        const list = [...eq.members].map((k) => k + 1).join(' and ');
        eq.label =
          method === 'mesh'
            ? `KVL around the supermesh of meshes ${list}`
            : `Combined KVL of loops ${list}`;
        return eq;
      });
      steps.push({
        id: `combine-${id}`,
        kind: 'transform',
        title: method === 'mesh' ? `Supermesh around ${id}` : `Combine the loops through ${id}`,
        text: `${id} is shared by ${containing.length} ${name}s and the voltage across it is unknown. Write KVL around the outside of the combined ${name}s, where ${id} is not crossed. In effect, add the KVL equations so that the voltage across ${id} cancels. ${id}'s current constraint supplies the missing equation.`,
        highlight: { elementIds: [id] },
      });
      working = [...others, ...combined];
    }
  }

  const equations: Tracked[] = [
    ...(working.map(tidy) as Tracked[]),
    ...(constraints.map(tidy) as Tracked[]),
  ];
  const currentUnknowns = cycles.map((_, k) => loopCurrent(k));
  if (equations.length !== currentUnknowns.length) {
    return refuse(method, 'failed', [
      `${equations.length} equations were left for ${currentUnknowns.length} loop currents, so ${name} analysis cannot be set up for this circuit (for example, current sources in a loop with no other path).`,
    ]);
  }
  const system = solveEquations(currentUnknowns, equations);
  if (!system.ok)
    return refuse(
      method,
      'failed',
      [system.reason],
      [createDiagnostic('E_ZERO_DETERMINANT', system.reason)],
    );

  const elementCurrents: Record<ElementId, number> = {};
  for (const edge of edges) {
    elementCurrents[edge.element.id] = (membership.get(edge.index) ?? []).reduce(
      (sum, m) => sum + m.sign * system.values.get(loopCurrent(m.cycle))!,
      0,
    );
  }

  // Trace.
  const edgeNames = (cycle: Cycle): string =>
    cycle.map((c) => edges[c.edge]!.element.id).join(', ');
  const intro: Step[] = [
    {
      id: 'branches',
      kind: 'identify',
      title: 'Identify the branches',
      text:
        `The circuit has ${edges.length} branches that carry DC current: ${edges.map((e) => e.element.id).join(', ')}.` +
        (ignored.length > 0
          ? ` ${ignored.join(', ')} ${ignored.length === 1 ? 'is' : 'are'} open at DC and ${ignored.length === 1 ? 'is' : 'are'} left out.`
          : ''),
    },
    ...cycles.map((cycle, k): Step => ({
      id: `${name}-${k + 1}`,
      kind: 'identify',
      title: `${Name} ${k + 1}`,
      text: `${Name} current i${k + 1} flows around the path ${[...cycleNodes(edges, cycle), cycleNodes(edges, cycle)[0]!].join(' → ')}, through ${edgeNames(cycle)}. A branch used by two ${name}s carries the difference or sum of their currents, depending on their directions.`,
      highlight: { elementIds: cycle.map((c) => edges[c.edge]!.element.id) },
    })),
  ];
  const records: EquationRecord[] = equations.map((e) => toRecord(e, symbol, currentUnknowns));
  const equationSteps = equations.map((eq, index): Step => ({
    id: eq.id,
    kind: 'equation',
    title: eq.label,
    text:
      eq.kind === 'constraint'
        ? 'A current source fixes the current in its branch, which gives one equation between the loop currents.'
        : 'Going once around, the voltage drops add up to zero. A resistor drops R × (the branch current), and a voltage source adds or subtracts its voltage.',
    latex: [records[index]!.latex],
  }));
  const unknownQuantities: Record<string, Quantity> = {};
  const solveSteps = currentUnknowns.map((u, k): Step => {
    const value = system.values.get(u)!;
    unknownQuantities[`i${k + 1}`] = { value, unit: 'A' };
    return {
      id: `solve-${u}`,
      kind: 'solve',
      title: `${Name} current i${k + 1}`,
      text: `Solving the equations gives i${k + 1} = ${textQuantity(value, 'A')}.`,
      latex: [`i_{${k + 1}} = ${texQuantity(value, 'A')}`],
      answer: { quantity: { value, unit: 'A' }, relTol: 1e-3 },
    };
  });
  const branchStep: Step = {
    id: 'branch-currents',
    kind: 'result',
    title: 'Branch currents',
    text:
      edges
        .map((e) => `I(${e.element.id}) = ${textQuantity(elementCurrents[e.element.id]!, 'A')}`)
        .join('; ') +
      `. Each is the sum of the ${name} currents through the branch, with a sign for direction. Positive means from the first terminal to the second.`,
  };

  // Cross-check against MNA.
  const reference = solveDC(circuit);
  if (reference.status === 'failed')
    return refuse(
      method,
      'failed',
      ['The reference solver could not solve the circuit.'],
      reference.diagnostics,
    );
  const scale = Math.max(
    NOISE_FLOOR,
    ...Object.values(reference.elements).map((e) => Math.abs(e.current)),
  );
  const mismatch = Math.max(
    0,
    ...edges.map(
      (e) =>
        Math.abs(elementCurrents[e.element.id]! - reference.elements[e.element.id]!.current) /
        scale,
    ),
  );
  if (mismatch > TOLERANCE.identity) {
    return refuse(
      method,
      'failed',
      [
        `${Name} analysis and the MNA solver disagree by a relative ${mismatch.toExponential(2)}. This is an internal error.`,
      ],
      [createDiagnostic('E_METHOD_MISMATCH', `${Name} analysis disagrees with the MNA solver.`)],
    );
  }
  const report = makeReport([
    checkRelative(
      `${name}.matches-mna`,
      'Every branch current matches the MNA solution',
      mismatch,
      TOLERANCE.identity,
    ),
    checkRelative(
      `${name}.residual`,
      `The ${name} equations are satisfied (relative residual)`,
      system.relativeResidual,
      TOLERANCE.residual,
    ),
    checkRelative(
      'solves.verified',
      'The MNA solve used for the comparison passed its own verification',
      reference.verification.verified ? 0 : 1,
      0,
    ),
  ]);
  const verification: Step = {
    id: 'verification',
    kind: 'check',
    title: 'Verification',
    text: report.verified
      ? 'The branch currents agree with an independent solution by modified nodal analysis.'
      : `Verification FAILED: ${report.checks
          .filter((c) => !c.passed)
          .map((c) => c.label)
          .join('; ')}.`,
  };

  return {
    status: 'ok',
    method,
    theory: {
      summary:
        method === 'mesh'
          ? "Mesh analysis (planar circuits): assign a current to each window of the circuit and write Kirchhoff's voltage law around each. A current source on one mesh fixes that mesh's current. A current source shared by two meshes joins them into a supermesh."
          : "Loop analysis: choose a set of independent closed loops, assign a current to each, and write Kirchhoff's voltage law around each loop. It works for any circuit, planar or not.",
      formulasLatex: [
        '\\sum V = 0 \\text{ around each loop}',
        'V_R = R \\, I_{branch}',
        'R\\,\\mathbf{i} = \\mathbf{v}',
      ],
    },
    steps: [
      ...intro,
      ...steps,
      ...equationSteps,
      {
        id: 'matrix',
        kind: 'equation',
        title: 'Matrix form',
        text: 'The same equations as a matrix equation.',
        latex: [matrixLatex(equations, currentUnknowns, symbol)],
      },
      ...solveSteps,
      branchStep,
      verification,
    ],
    equations: records,
    unknowns: unknownQuantities,
    answer: unknownQuantities,
    elementCurrents,
    verification: report,
    diagnostics: [],
    engineVersion: ENGINE_VERSION,
  };
}

export const solveMesh = (circuit: Circuit): MethodResult => solveLoops(circuit, 'mesh');
export const solveLoop = (circuit: Circuit): MethodResult => solveLoops(circuit, 'loop');

/**
 * Branch-current analysis: one unknown current for every branch, Kirchhoff's current law at the
 * nodes and Kirchhoff's voltage law around a set of independent loops. Current sources have a known
 * current and an unknown voltage, which stays as an extra unknown.
 */
export function solveBranch(circuit: Circuit): MethodResult {
  const method: CycleMethod = 'branch';
  const prepared = prepare(circuit, method);
  if ('status' in prepared) return prepared;
  const { edges, ignored } = prepared;

  const cycles = fundamentalCycles(edges);
  const sources = edges.filter((e) => isCurrentSource(e.element.type));
  const currentUnknown = (e: BranchEdge): string => `i:${e.element.id}`;
  const voltageUnknown = (e: BranchEdge): string => `v:${e.element.id}`;
  const unknowns = edges.map((e) =>
    isCurrentSource(e.element.type) ? voltageUnknown(e) : currentUnknown(e),
  );
  const symbol = (u: string): string =>
    u.startsWith('v:') ? `v_{${u.slice(2)}}` : `I_{${u.slice(2)}}`;

  // KCL at every node except one in each connected piece.
  const nodes = [...new Set(edges.flatMap((e) => [e.a, e.b]))];
  const seen = new Set<string>();
  const adjacency = new Map<string, string[]>();
  for (const e of edges) {
    adjacency.set(e.a, [...(adjacency.get(e.a) ?? []), e.b]);
    adjacency.set(e.b, [...(adjacency.get(e.b) ?? []), e.a]);
  }
  const reference = new Set<string>();
  for (const start of [circuit.ground, ...nodes]) {
    if (seen.has(start) || !adjacency.has(start)) continue;
    reference.add(start);
    for (const queue = [start]; queue.length > 0;) {
      const node = queue.pop()!;
      if (seen.has(node)) continue;
      seen.add(node);
      queue.push(...(adjacency.get(node) ?? []));
    }
  }
  const equations: Equation[] = [];
  for (const node of nodes) {
    if (reference.has(node)) continue;
    const eq = makeEquation(`kcl:${node}`, 'kcl', `KCL at node ${node}`);
    for (const e of edges) {
      if (e.a === e.b) continue;
      const sign = e.a === node ? 1 : e.b === node ? -1 : 0;
      if (sign === 0) continue;
      if (isCurrentSource(e.element.type)) eq.rhs -= sign * dcValue(e.element);
      else addTerm(eq, currentUnknown(e), sign);
    }
    equations.push(tidy(eq));
  }
  cycles.forEach((cycle, k) => {
    const eq = makeEquation(`kvl:${k + 1}`, 'kvl', `KVL around loop ${k + 1}`);
    for (const c of cycle) {
      const edge = edges[c.edge]!;
      const type = edge.element.type;
      if (type === 'resistor') addTerm(eq, currentUnknown(edge), c.sign * resistanceOf(edge));
      else if (isVoltageSource(type)) eq.rhs -= c.sign * dcValue(edge.element);
      else if (isCurrentSource(type)) addTerm(eq, voltageUnknown(edge), c.sign);
    }
    equations.push(tidy(eq));
  });

  const system = solveEquations(unknowns, equations);
  if (!system.ok)
    return refuse(
      method,
      'failed',
      [system.reason],
      [createDiagnostic('E_ZERO_DETERMINANT', system.reason)],
    );

  const elementCurrents: Record<ElementId, number> = {};
  for (const e of edges) {
    elementCurrents[e.element.id] = isCurrentSource(e.element.type)
      ? dcValue(e.element)
      : system.values.get(currentUnknown(e))!;
  }

  const records = equations.map((e) => toRecord(e, symbol, unknowns));
  const unknownQuantities: Record<string, Quantity> = {};
  const steps: Step[] = [
    {
      id: 'branches',
      kind: 'identify',
      title: 'One unknown for every branch',
      text:
        `Give every branch a current, measured from its first terminal to its second: ${edges
          .filter((e) => !isCurrentSource(e.element.type))
          .map((e) => `I(${e.element.id})`)
          .join(', ')}. ` +
        (sources.length > 0
          ? `${sources.map((s) => s.element.id).join(', ')} already ${sources.length === 1 ? 'has' : 'have'} a known current, so its voltage is the unknown instead. `
          : '') +
        `There are ${unknowns.length} unknowns, so ${unknowns.length} equations are needed: KCL at ${equations.filter((e) => e.kind === 'kcl').length} node${equations.filter((e) => e.kind === 'kcl').length === 1 ? '' : 's'} and KVL around ${cycles.length} independent loop${cycles.length === 1 ? '' : 's'}.` +
        (ignored.length > 0
          ? ` ${ignored.join(', ')} ${ignored.length === 1 ? 'is' : 'are'} open at DC and left out.`
          : ''),
    },
    ...equations.map((eq, index): Step => ({
      id: eq.id,
      kind: 'equation',
      title: eq.label,
      text:
        eq.kind === 'kcl'
          ? 'The currents leaving the node add up to zero.'
          : 'Going once around the loop, the voltage drops add up to zero.',
      latex: [records[index]!.latex],
    })),
    {
      id: 'matrix',
      kind: 'equation',
      title: 'Matrix form',
      text: 'The same equations as a matrix equation.',
      latex: [matrixLatex(equations, unknowns, symbol)],
    },
  ];
  for (const u of unknowns) {
    const value = system.values.get(u)!;
    const isVoltage = u.startsWith('v:');
    unknownQuantities[`${isVoltage ? 'V' : 'I'}(${u.slice(2)})`] = {
      value,
      unit: isVoltage ? 'V' : 'A',
    };
    steps.push({
      id: `solve-${u}`,
      kind: 'solve',
      title: isVoltage ? `Voltage across ${u.slice(2)}` : `Current in ${u.slice(2)}`,
      text: `${isVoltage ? 'V' : 'I'}(${u.slice(2)}) = ${textQuantity(value, isVoltage ? 'V' : 'A')}.`,
      latex: [`${symbol(u)} = ${texQuantity(value, isVoltage ? 'V' : 'A')}`],
      answer: { quantity: { value, unit: isVoltage ? 'V' : 'A' }, relTol: 1e-3 },
    });
  }

  const reference2 = solveDC(circuit);
  if (reference2.status === 'failed')
    return refuse(
      method,
      'failed',
      ['The reference solver could not solve the circuit.'],
      reference2.diagnostics,
    );
  const scale = Math.max(
    NOISE_FLOOR,
    ...Object.values(reference2.elements).map((e) => Math.abs(e.current)),
  );
  const mismatch = Math.max(
    0,
    ...edges.map(
      (e) =>
        Math.abs(elementCurrents[e.element.id]! - reference2.elements[e.element.id]!.current) /
        scale,
    ),
  );
  if (mismatch > TOLERANCE.identity) {
    return refuse(
      method,
      'failed',
      [
        `Branch-current analysis and the MNA solver disagree by a relative ${mismatch.toExponential(2)}. This is an internal error.`,
      ],
      [
        createDiagnostic(
          'E_METHOD_MISMATCH',
          'Branch-current analysis disagrees with the MNA solver.',
        ),
      ],
    );
  }
  const report = makeReport([
    checkRelative(
      'branch.matches-mna',
      'Every branch current matches the MNA solution',
      mismatch,
      TOLERANCE.identity,
    ),
    checkRelative(
      'branch.residual',
      'The equations are satisfied (relative residual)',
      system.relativeResidual,
      TOLERANCE.residual,
    ),
    checkRelative(
      'solves.verified',
      'The MNA solve used for the comparison passed its own verification',
      reference2.verification.verified ? 0 : 1,
      0,
    ),
  ]);
  steps.push({
    id: 'verification',
    kind: 'check',
    title: 'Verification',
    text: report.verified
      ? 'The branch currents agree with an independent solution by modified nodal analysis.'
      : `Verification FAILED: ${report.checks
          .filter((c) => !c.passed)
          .map((c) => c.label)
          .join('; ')}.`,
  });

  return {
    status: 'ok',
    method: 'branch',
    theory: {
      summary:
        "Branch-current analysis: give every branch its own unknown current, then write Kirchhoff's current law at the nodes and Kirchhoff's voltage law around independent loops until there are as many equations as unknowns.",
      formulasLatex: [
        '\\sum I_{leaving} = 0 \\text{ at each node}',
        '\\sum V = 0 \\text{ around each loop}',
      ],
    },
    steps,
    equations: records,
    unknowns: unknownQuantities,
    answer: unknownQuantities,
    elementCurrents,
    verification: report,
    diagnostics: [],
    engineVersion: ENGINE_VERSION,
  };
}

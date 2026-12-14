import { solveDC } from '../analysis/dc.ts';
import type { Circuit, Element, ElementId, NodeId } from '../compile/circuit.ts';
import { GROUND_NODE } from '../compile/circuit.ts';
import { DisjointSets } from '../compile/dsu.ts';
import { naturalCompare } from '../compile/naturalCompare.ts';
import { createDiagnostic } from '../diagnostics/diagnostics.ts';
import { dcValue } from '../mna/assemble.ts';
import { checkDcStructure } from '../structure/dc.ts';
import { texQuantity, textQuantity } from '../trace/latex.ts';
import type { Quantity, Step } from '../trace/types.ts';
import { NOISE_FLOOR, TOLERANCE, checkRelative, makeReport } from '../verify/report.ts';
import { ENGINE_VERSION } from '../version.ts';
import { addTerm, makeEquation, matrixLatex, solveEquations, tidy, toRecord } from './equations.ts';
import type { Equation } from './equations.ts';
import type { EquationRecord, MethodRefused, MethodResult } from './types.ts';

const NODAL_TYPES = new Set([
  'resistor',
  'capacitor',
  'inductor',
  'dc_voltage',
  'ac_voltage',
  'dc_current',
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

function refuse(
  status: MethodRefused['status'],
  reasons: string[],
  diagnostics = reasons.map((r) => createDiagnostic('E_THEOREM_NOT_APPLICABLE', r)),
): MethodRefused {
  return { status, method: 'nodal', reasons, diagnostics, engineVersion: ENGINE_VERSION };
}

/** A current written as `constant + sum(coefficient * V(node))`. */
interface Expression {
  terms: Map<NodeId, number>;
  constant: number;
}

/** A relation `V(p) - V(n) + sum(k * V(q)) = rhs` between node voltages. */
interface Constraint {
  element: ElementId;
  p: NodeId;
  n: NodeId;
  terms: Map<NodeId, number>;
  rhs: number;
  /** Whether it ties two nodes into one supernode. Op-amps and amplifiers only add an equation. */
  joins: boolean;
  /** The node whose KCL is skipped because the element supplies an unknown current there. */
  omitKcl?: NodeId;
}

function relative(a: number, b: number, scale: number): number {
  return scale <= NOISE_FLOOR ? 0 : Math.abs(a - b) / scale;
}

/**
 * Nodal analysis: choose a reference node, write Kirchhoff's current law at every other node,
 * and solve for the node voltages. A voltage source between two non-reference nodes makes a
 * supernode: one KCL equation covers both nodes, and the source adds a constraint.
 *
 * The result is cross-checked against the MNA solver. A disagreement is an internal error and is
 * reported with both answers; it is never silently resolved.
 */
export function solveNodal(circuit: Circuit): MethodResult {
  const reasons: string[] = [];
  for (const element of circuit.elements) {
    if (!NODAL_TYPES.has(element.type))
      reasons.push(`${element.id} (${element.type}) is not supported by nodal analysis yet.`);
  }
  const byId = new Map(circuit.elements.map((e) => [e.id, e]));

  /** A controlling current as a function of node voltages. Only some elements allow this. */
  const controlling = (id: ElementId, by: Element): Expression | undefined => {
    const c = byId.get(id);
    if (c === undefined) return undefined;
    if (c.type === 'resistor') {
      const g = 1 / (c.params['resistance'] as number);
      const terms = new Map<NodeId, number>();
      terms.set(c.nodes['A']!, (terms.get(c.nodes['A']!) ?? 0) + g);
      terms.set(c.nodes['B']!, (terms.get(c.nodes['B']!) ?? 0) - g);
      return { terms, constant: 0 };
    }
    if (c.type === 'capacitor' || (c.type === 'switch' && c.params['closed'] !== true))
      return { terms: new Map(), constant: 0 };
    if (c.type === 'dc_current' || c.type === 'ac_current')
      return { terms: new Map(), constant: dcValue(c) };
    reasons.push(
      `${by.id} is controlled by the current in ${c.id}, which nodal analysis cannot write in terms of node voltages. Use the MNA solver instead.`,
    );
    return undefined;
  };

  const constraints: Constraint[] = [];
  for (const e of circuit.elements) {
    const n = (t: string): NodeId => e.nodes[t]!;
    switch (e.type) {
      case 'dc_voltage':
      case 'ac_voltage':
        constraints.push({
          element: e.id,
          p: n('P'),
          n: n('N'),
          terms: new Map(),
          rhs: dcValue(e),
          joins: true,
        });
        break;
      case 'short':
      case 'inductor':
        constraints.push({
          element: e.id,
          p: n('A'),
          n: n('B'),
          terms: new Map(),
          rhs: 0,
          joins: true,
        });
        break;
      case 'switch':
        if (e.params['closed'] === true)
          constraints.push({
            element: e.id,
            p: n('A'),
            n: n('B'),
            terms: new Map(),
            rhs: 0,
            joins: true,
          });
        break;
      case 'coupled_inductors':
        constraints.push({
          element: `${e.id}:1`,
          p: n('A1'),
          n: n('B1'),
          terms: new Map(),
          rhs: 0,
          joins: true,
        });
        constraints.push({
          element: `${e.id}:2`,
          p: n('A2'),
          n: n('B2'),
          terms: new Map(),
          rhs: 0,
          joins: true,
        });
        break;
      case 'vcvs': {
        const mu = e.params['gain'] as number;
        constraints.push({
          element: e.id,
          p: n('P'),
          n: n('N'),
          terms: new Map([
            [n('CP'), -mu],
            [n('CN'), mu],
          ]),
          rhs: 0,
          joins: true,
        });
        break;
      }
      case 'ccvs': {
        const r = e.params['transresistance'] as number;
        const control = controlling(e.control!.elementId, e);
        if (control === undefined) break;
        const terms = new Map<NodeId, number>();
        for (const [node, c] of control.terms) terms.set(node, (terms.get(node) ?? 0) - r * c);
        constraints.push({
          element: e.id,
          p: n('P'),
          n: n('N'),
          terms,
          rhs: r * control.constant,
          joins: true,
        });
        break;
      }
      case 'cccs':
        controlling(e.control!.elementId, e); // reports a controller that cannot be written in node voltages
        break;
      case 'opamp_ideal':
        constraints.push({
          element: e.id,
          p: n('INP'),
          n: n('INN'),
          terms: new Map(),
          rhs: 0,
          joins: false,
          omitKcl: n('OUT'),
        });
        break;
      case 'amplifier_ideal':
        constraints.push({
          element: e.id,
          p: n('OUT'),
          n: GROUND_NODE,
          terms: new Map([[n('IN'), -(e.params['gain'] as number)]]),
          rhs: 0,
          joins: false,
          omitKcl: n('OUT'),
        });
        break;
      default:
        break;
    }
  }
  if (reasons.length > 0) return refuse('not_applicable', reasons);

  const structural = checkDcStructure(circuit);
  if (structural.length > 0) return refuse('failed', ['The circuit cannot be solved.'], structural);

  // Group nodes joined by voltage sources into supernodes.
  const unknowns = circuit.nodes.filter((n) => n !== GROUND_NODE).sort(naturalCompare);
  const sets = new DisjointSets();
  for (const node of circuit.nodes) sets.add(node);
  for (const c of constraints) if (c.joins) sets.union(c.p, c.n);
  const omitted = new Set(constraints.flatMap((c) => (c.omitKcl === undefined ? [] : [c.omitKcl])));
  const symbol = (node: string): string => `V_{${node}}`;

  const addNode = (eq: Equation, node: NodeId, coefficient: number): void => {
    if (node !== GROUND_NODE) addTerm(eq, node, coefficient);
  };

  /** Add the current leaving `node` into non-voltage-defined parts, to the equation. */
  const addLeavingCurrents = (eq: Equation, node: NodeId): void => {
    for (const e of circuit.elements) {
      for (const [terminal, at] of Object.entries(e.nodes)) {
        if (at !== node) continue;
        switch (e.type) {
          case 'resistor': {
            const g = 1 / (e.params['resistance'] as number);
            const other = terminal === 'A' ? e.nodes['B']! : e.nodes['A']!;
            addNode(eq, node, g);
            addNode(eq, other, -g);
            break;
          }
          case 'dc_current':
          case 'ac_current':
            eq.rhs += terminal === 'A' ? -dcValue(e) : dcValue(e);
            break;
          case 'vccs': {
            if (terminal !== 'P' && terminal !== 'N') break;
            const sign = terminal === 'P' ? 1 : -1;
            const gm = e.params['transconductance'] as number;
            addNode(eq, e.nodes['CP']!, sign * gm);
            addNode(eq, e.nodes['CN']!, -sign * gm);
            break;
          }
          case 'cccs': {
            const sign = terminal === 'A' ? 1 : -1;
            const beta = e.params['gain'] as number;
            const control = controlling(e.control!.elementId, e)!;
            for (const [q, c] of control.terms) addNode(eq, q, sign * beta * c);
            eq.rhs -= sign * beta * control.constant;
            break;
          }
          default:
            break;
        }
      }
    }
  };

  const groups = new Map<string, NodeId[]>();
  for (const node of circuit.nodes)
    groups.set(sets.find(node), [...(groups.get(sets.find(node)) ?? []), node]);
  const groupList = [...groups.values()]
    .map((members) => members.sort(naturalCompare))
    .sort((a, b) => naturalCompare(a[0]!, b[0]!));

  const equations: Equation[] = [];
  const steps: Step[] = [];
  const supernodes: NodeId[][] = [];
  for (const members of groupList) {
    if (members.includes(GROUND_NODE) || members.some((m) => omitted.has(m))) continue;
    const eq = makeEquation(
      `kcl:${members.join('+')}`,
      members.length > 1 ? 'supernode' : 'kcl',
      members.length > 1
        ? `KCL at the supernode (${members.join(', ')})`
        : `KCL at node ${members[0]}`,
    );
    for (const node of members) addLeavingCurrents(eq, node);
    equations.push(tidy(eq));
    if (members.length > 1) supernodes.push(members);
  }
  for (const c of constraints) {
    const eq = makeEquation(
      `constraint:${c.element}`,
      'constraint',
      `${c.element} fixes the voltage relation`,
    );
    addNode(eq, c.p, 1);
    addNode(eq, c.n, -1);
    for (const [node, k] of c.terms) addNode(eq, node, k);
    eq.rhs = c.rhs;
    equations.push(tidy(eq));
  }

  if (equations.length !== unknowns.length) {
    return refuse('failed', [
      `${equations.length} equations were written for ${unknowns.length} unknown node voltages, so nodal analysis cannot be set up for this circuit.`,
    ]);
  }
  const system = solveEquations(unknowns, equations);
  if (!system.ok)
    return refuse(
      'failed',
      [system.reason],
      [createDiagnostic('E_ZERO_DETERMINANT', system.reason)],
    );

  const nodeVoltages: Record<NodeId, number> = { [GROUND_NODE]: 0 };
  for (const [node, value] of system.values) nodeVoltages[node] = value;

  // Currents that follow from the node voltages directly.
  const elementCurrents: Record<ElementId, number> = {};
  for (const e of circuit.elements) {
    const v = (t: string): number => nodeVoltages[e.nodes[t]!]!;
    if (e.type === 'resistor')
      elementCurrents[e.id] = (v('A') - v('B')) / (e.params['resistance'] as number);
    else if (e.type === 'capacitor') elementCurrents[e.id] = 0;
    else if (e.type === 'dc_current' || e.type === 'ac_current') elementCurrents[e.id] = dcValue(e);
    else if (e.type === 'vccs')
      elementCurrents[e.id] = (e.params['transconductance'] as number) * (v('CP') - v('CN'));
  }

  // Trace.
  steps.push({
    id: 'reference',
    kind: 'identify',
    title: 'Choose the reference node',
    text: `Take node ${GROUND_NODE} (ground) as the reference, at 0 V. The unknowns are the voltages of the other ${unknowns.length} node${unknowns.length === 1 ? '' : 's'}: ${unknowns.map((n) => `V(${n})`).join(', ')}.`,
    highlight: { nodeIds: [GROUND_NODE] },
  });
  for (const members of supernodes) {
    const links = constraints
      .filter((c) => c.joins && members.includes(c.p) && members.includes(c.n))
      .map((c) => c.element);
    steps.push({
      id: `supernode-${members.join('-')}`,
      kind: 'transform',
      title: `Supernode (${members.join(', ')})`,
      text: `${links.join(', ')} joins nodes ${members.join(' and ')} with a voltage, and the current through it is not known. Treat the nodes as one supernode: write a single KCL equation for the pair (the source current cancels), and add the source's voltage as a constraint.`,
      highlight: { nodeIds: members, elementIds: links },
    });
  }
  const records: EquationRecord[] = equations.map((e) => toRecord(e, symbol, unknowns));
  equations.forEach((eq, index) => {
    steps.push({
      id: eq.id,
      kind: 'equation',
      title: eq.label,
      text:
        eq.kind === 'constraint'
          ? 'A voltage source (or part that sets a voltage) gives one equation between node voltages.'
          : 'The currents leaving the node(s) through resistors and current sources add up to zero. Each resistor contributes (V − V_other) / R.',
      latex: [records[index]!.latex],
    });
  });
  steps.push({
    id: 'matrix',
    kind: 'equation',
    title: 'Matrix form',
    text: 'The same equations written as a matrix equation G v = i.',
    latex: [matrixLatex(equations, unknowns, symbol)],
  });
  const unknownQuantities: Record<string, Quantity> = {};
  for (const node of unknowns) {
    const value = nodeVoltages[node]!;
    unknownQuantities[`V(${node})`] = { value, unit: 'V' };
    steps.push({
      id: `solve-${node}`,
      kind: 'solve',
      title: `Voltage at node ${node}`,
      text: `Solving the equations gives V(${node}) = ${textQuantity(value, 'V')}.`,
      latex: [`V_{${node}} = ${texQuantity(value, 'V')}`],
      answer: { quantity: { value, unit: 'V' }, relTol: 1e-3 },
      highlight: { nodeIds: [node] },
    });
  }
  const currentList = Object.entries(elementCurrents).filter(
    ([id]) => byId.get(id)!.type === 'resistor',
  );
  if (currentList.length > 0) {
    steps.push({
      id: 'currents',
      kind: 'result',
      title: 'Resistor currents',
      text:
        currentList.map(([id, i]) => `I(${id}) = ${textQuantity(i, 'A')}`).join('; ') +
        '. Each is (V at terminal A − V at terminal B) / R.',
    });
  }

  // Cross-check against the MNA solver.
  const reference = solveDC(circuit);
  if (reference.status === 'failed')
    return refuse(
      'failed',
      ['The reference solver could not solve the circuit.'],
      reference.diagnostics,
    );
  const voltageScale = Math.max(
    NOISE_FLOOR,
    ...Object.values(reference.nodeVoltages).map(Math.abs),
  );
  const worstVoltage = Math.max(
    0,
    ...circuit.nodes.map((node) =>
      relative(nodeVoltages[node]!, reference.nodeVoltages[node]!, voltageScale),
    ),
  );
  const currentScale = Math.max(
    NOISE_FLOOR,
    ...Object.values(reference.elements).map((e) => Math.abs(e.current)),
  );
  const worstCurrent = Math.max(
    0,
    ...Object.entries(elementCurrents).map(([id, i]) =>
      relative(i, reference.elements[id]!.current, currentScale),
    ),
  );
  const mismatch = Math.max(worstVoltage, worstCurrent);
  if (mismatch > TOLERANCE.identity) {
    return refuse(
      'failed',
      [
        `Nodal analysis and the MNA solver disagree by a relative ${mismatch.toExponential(2)}. This is an internal error.`,
      ],
      [createDiagnostic('E_METHOD_MISMATCH', 'Nodal analysis disagrees with the MNA solver.')],
    );
  }
  const report = makeReport([
    checkRelative(
      'nodal.matches-mna',
      'Every node voltage and element current matches the MNA solution',
      mismatch,
      TOLERANCE.identity,
    ),
    checkRelative(
      'nodal.residual',
      'The nodal equations are satisfied (relative residual)',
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
  steps.push({
    id: 'verification',
    kind: 'check',
    title: 'Verification',
    text: report.verified
      ? 'The node voltages and currents agree with an independent solution by modified nodal analysis.'
      : `Verification FAILED: ${report.checks
          .filter((c) => !c.passed)
          .map((c) => c.label)
          .join('; ')}.`,
  });

  return {
    status: 'ok',
    method: 'nodal',
    theory: {
      summary:
        "Nodal analysis: pick a reference node and write Kirchhoff's current law at each other node, with each resistor current expressed as (V_a − V_b) / R. The result is one equation per unknown node voltage. A voltage source between two non-reference nodes makes a supernode: write one KCL equation for the pair and add the source's voltage as a constraint.",
      formulasLatex: [
        '\\sum I_{leaving} = 0',
        'I_R = \\frac{V_a - V_b}{R}',
        'G\\,\\mathbf{v} = \\mathbf{i}',
      ],
    },
    steps,
    equations: records,
    unknowns: unknownQuantities,
    answer: unknownQuantities,
    nodeVoltages,
    elementCurrents,
    verification: report,
    diagnostics: [],
    engineVersion: ENGINE_VERSION,
  };
}

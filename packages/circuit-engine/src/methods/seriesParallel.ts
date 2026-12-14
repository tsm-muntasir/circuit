import { solveDC } from '../analysis/dc.ts';
import { deactivateSources, makeCurrentSource, withElements } from '../analysis/circuitOps.ts';
import type { Circuit, Element, NodeId } from '../compile/circuit.ts';
import { GROUND_NODE } from '../compile/circuit.ts';
import { DisjointSets } from '../compile/dsu.ts';
import { naturalCompare } from '../compile/naturalCompare.ts';
import { createDiagnostic } from '../diagnostics/diagnostics.ts';
import { texQuantity, textQuantity } from '../trace/latex.ts';
import type { Step } from '../trace/types.ts';
import { NOISE_FLOOR, TOLERANCE, checkRelative, makeReport } from '../verify/report.ts';
import { ENGINE_VERSION } from '../version.ts';
import type { MethodRefused, MethodResult, TwoTerminalPort } from './types.ts';

interface Edge {
  uid: number;
  /** What to call it in text: "R2", "(R2∥R3)", "(R1+R4)". */
  label: string;
  a: NodeId;
  b: NodeId;
  r: number;
}

const DEPENDENT_OR_ACTIVE = new Set([
  'vcvs',
  'vccs',
  'ccvs',
  'cccs',
  'opamp_ideal',
  'amplifier_ideal',
]);

function refused(status: MethodRefused['status'], reasons: string[]): MethodRefused {
  return {
    status,
    method: 'equivalent-resistance',
    reasons,
    diagnostics: reasons.map((reason) => createDiagnostic('E_THEOREM_NOT_APPLICABLE', reason)),
    engineVersion: ENGINE_VERSION,
  };
}

function relative(a: number, b: number): number {
  const scale = Math.max(Math.abs(a), Math.abs(b));
  return scale <= NOISE_FLOOR ? 0 : Math.abs(a - b) / scale;
}

/** Resistance seen at the port by driving it with a 1 A test source. Works with dependent sources too. */
function testSourceResistance(
  circuit: Circuit,
  port: TwoTerminalPort,
): { ok: true; resistance: number; verified: boolean } | { ok: false } {
  const test = withElements(
    deactivateSources(circuit),
    makeCurrentSource('TEST_I', port.negative, port.positive, 1),
  );
  const solved = solveDC(test);
  if (solved.status === 'failed') return { ok: false };
  return {
    ok: true,
    resistance: solved.nodeVoltages[port.positive]! - solved.nodeVoltages[port.negative]!,
    verified: solved.verification.verified,
  };
}

/**
 * Equivalent resistance between two nodes with the independent sources switched off.
 *
 * For a network of resistors it reduces step by step: parallel resistors combine, series
 * resistors combine, branches that carry no current drop out. When neither applies (a bridge,
 * for example) it removes a node with the star-mesh transformation, which for three
 * resistors is the familiar Y to delta conversion. Each step is recorded.
 *
 * When the network has dependent sources the reduction does not apply, and the 1 A test source
 * method is used instead. In both cases the answer is checked against the test-source method.
 */
export function equivalentResistance(circuit: Circuit, port: TwoTerminalPort): MethodResult {
  const reasons: string[] = [];
  for (const node of [port.positive, port.negative]) {
    if (!circuit.nodes.includes(node))
      reasons.push(`The node "${node}" does not exist in the circuit.`);
  }
  if (port.positive === port.negative) reasons.push('The two terminals are the same node.');
  if (reasons.length > 0) return refused('not_applicable', reasons);

  const unsupported = circuit.elements.filter(
    (e) =>
      ![
        'resistor',
        'capacitor',
        'inductor',
        'dc_voltage',
        'ac_voltage',
        'dc_current',
        'ac_current',
        'short',
        'switch',
        'coupled_inductors',
      ].includes(e.type) && !DEPENDENT_OR_ACTIVE.has(e.type),
  );
  if (unsupported.length > 0) {
    return refused(
      'not_applicable',
      unsupported.map(
        (e) => `${e.id} (${e.type}) is not a linear element the solver supports yet.`,
      ),
    );
  }

  const dependent = circuit.elements.filter((e) => DEPENDENT_OR_ACTIVE.has(e.type));
  const reference = testSourceResistance(circuit, port);

  if (dependent.length > 0) {
    if (!reference.ok) return refused('failed', ['The equivalent resistance could not be found.']);
    const steps: Step[] = [
      {
        id: 'method',
        kind: 'identify',
        title: 'Series and parallel reduction does not apply',
        text: `${dependent.map((e) => e.id).join(', ')} ${dependent.length === 1 ? 'is a dependent source' : 'are dependent sources'}, so resistances cannot simply be combined. Use a test source instead.`,
      },
      {
        id: 'test-source',
        kind: 'solve',
        title: 'Test source',
        text: `Switch off the independent sources, drive the terminals with 1 A and measure the voltage: R_eq = V / I = ${textQuantity(reference.resistance, 'Ω')}.`,
        latex: [`R_{eq} = \\frac{V_{test}}{I_{test}} = ${texQuantity(reference.resistance, 'Ω')}`],
        answer: { quantity: { value: reference.resistance, unit: 'Ω' }, relTol: 1e-3 },
      },
    ];
    return solved(reference.resistance, steps, [
      checkRelative(
        'solves.verified',
        'The solve used passed its own verification',
        reference.verified ? 0 : 1,
        0,
      ),
    ]);
  }

  // Build the resistor graph. Shorted elements merge nodes, open ones disappear.
  const merge = new DisjointSets();
  for (const node of circuit.nodes) merge.add(node);
  for (const element of circuit.elements) {
    switch (element.type) {
      case 'dc_voltage':
      case 'ac_voltage':
        merge.union(element.nodes['P']!, element.nodes['N']!);
        break;
      case 'inductor':
      case 'short':
        merge.union(element.nodes['A']!, element.nodes['B']!);
        break;
      case 'switch':
        if (element.params['closed'] === true)
          merge.union(element.nodes['A']!, element.nodes['B']!);
        break;
      case 'coupled_inductors':
        merge.union(element.nodes['A1']!, element.nodes['B1']!);
        merge.union(element.nodes['A2']!, element.nodes['B2']!);
        break;
      default:
        break;
    }
  }
  const rep = (node: NodeId): NodeId => merge.find(node);
  const positive = rep(port.positive);
  const negative = rep(port.negative);

  let uid = 0;
  let edges: Edge[] = circuit.elements
    .filter((e): e is Element => e.type === 'resistor')
    .map((e) => ({
      uid: uid++,
      label: e.id,
      a: rep(e.nodes['A']!),
      b: rep(e.nodes['B']!),
      r: e.params['resistance'] as number,
    }));

  const steps: Step[] = [];
  const snapshot = (): Circuit => snapshotOf(edges, positive, negative);
  steps.push({
    id: 'start',
    kind: 'identify',
    title: 'Switch off the sources',
    text: 'Independent voltage sources become short circuits and independent current sources become open circuits. Capacitors are open and inductors are short at DC. What remains between the terminals is a network of resistors.',
    circuit: snapshot(),
    highlight: { nodeIds: [port.positive, port.negative] },
  });

  if (positive === negative) {
    steps.push({
      id: 'shorted',
      kind: 'result',
      title: 'The terminals are shorted',
      text: 'The two terminals are connected by a short circuit, so R_eq = 0.',
      answer: { quantity: { value: 0, unit: 'Ω' }, relTol: 1e-3 },
    });
    return solved(0, steps, crossCheck(0, reference));
  }

  const isPort = (n: NodeId): boolean => n === positive || n === negative;
  const fmt = (e: Edge): string => `${e.label} (${textQuantity(e.r, 'Ω')})`;
  let counter = 0;
  const record = (title: string, text: string, latex: string[]): void => {
    counter += 1;
    steps.push({
      id: `reduce-${counter}`,
      kind: 'transform',
      title,
      text,
      latex,
      circuit: snapshot(),
    });
  };

  // Keep only the part of the network that connects to a terminal.
  const reachable = new Set<NodeId>([positive, negative]);
  for (let changed = true; changed;) {
    changed = false;
    for (const e of edges) {
      if (reachable.has(e.a) !== reachable.has(e.b)) {
        reachable.add(e.a);
        reachable.add(e.b);
        changed = true;
      }
    }
  }
  const dropped = edges.filter((e) => !reachable.has(e.a));
  if (dropped.length > 0) {
    edges = edges.filter((e) => reachable.has(e.a));
    record(
      'Ignore unconnected parts',
      `${dropped.map((e) => e.label).join(', ')} ${dropped.length === 1 ? 'is' : 'are'} not connected to the terminals, so ${dropped.length === 1 ? 'it has' : 'they have'} no effect.`,
      [],
    );
  }

  for (let guard = 0; guard < 10000; guard += 1) {
    const nodes = [...new Set(edges.flatMap((e) => [e.a, e.b]))];

    // 1. A resistor with both ends on one node is shorted out and carries no current.
    const loop = edges.find((e) => e.a === e.b);
    if (loop !== undefined) {
      edges = edges.filter((e) => e !== loop);
      record(
        `${loop.label} carries no current`,
        `Both ends of ${fmt(loop)} are on the same node, so no current flows through it and it can be removed.`,
        [],
      );
      continue;
    }

    // 2. Parallel: two resistors across the same pair of nodes.
    const seen = new Map<string, Edge>();
    let merged = false;
    for (const e of edges) {
      const key = [e.a, e.b].sort().join('|');
      const other = seen.get(key);
      if (other === undefined) {
        seen.set(key, e);
        continue;
      }
      const r = 1 / (1 / other.r + 1 / e.r);
      const label = `(${other.label}∥${e.label})`;
      edges = edges.filter((x) => x !== other && x !== e);
      edges.push({ uid: uid++, label, a: other.a, b: other.b, r });
      record(
        `Combine ${other.label} and ${e.label} in parallel`,
        `${fmt(other)} and ${fmt(e)} connect the same two nodes, so they are in parallel: R = R₁R₂ / (R₁ + R₂) = ${textQuantity(r, 'Ω')}.`,
        [
          `R_{${label}} = \\frac{1}{\\frac{1}{${texQuantity(other.r, 'Ω')}} + \\frac{1}{${texQuantity(e.r, 'Ω')}}} = ${texQuantity(r, 'Ω')}`,
        ],
      );
      merged = true;
      break;
    }
    if (merged) continue;

    // 3. A node that is not a terminal and has one resistor leads nowhere.
    const incident = (n: NodeId): Edge[] => edges.filter((e) => e.a === n || e.b === n);
    const dead = nodes.find((n) => !isPort(n) && incident(n).length === 1);
    if (dead !== undefined) {
      const e = incident(dead)[0]!;
      edges = edges.filter((x) => x !== e);
      record(
        `${e.label} carries no current`,
        `${fmt(e)} connects to a node with nothing else on it, so no current flows through it and it can be removed.`,
        [],
      );
      continue;
    }

    // 4. Series: a node that is not a terminal with exactly two resistors.
    const middle = nodes.find((n) => !isPort(n) && incident(n).length === 2);
    if (middle !== undefined) {
      const [first, second] = incident(middle) as [Edge, Edge];
      const r = first.r + second.r;
      const label = `(${first.label}+${second.label})`;
      const from = first.a === middle ? first.b : first.a;
      const to = second.a === middle ? second.b : second.a;
      edges = edges.filter((x) => x !== first && x !== second);
      edges.push({ uid: uid++, label, a: from, b: to, r });
      record(
        `Combine ${first.label} and ${second.label} in series`,
        `${fmt(first)} and ${fmt(second)} share a node with nothing else connected, so the same current flows through both: R = R₁ + R₂ = ${textQuantity(r, 'Ω')}.`,
        [
          `R_{${label}} = ${texQuantity(first.r, 'Ω')} + ${texQuantity(second.r, 'Ω')} = ${texQuantity(r, 'Ω')}`,
        ],
      );
      continue;
    }

    // 5. Stuck: remove the node with the fewest resistors by the star-mesh transformation.
    const interior = nodes.filter((n) => !isPort(n));
    if (interior.length === 0) break;
    const target = [...interior].sort(
      (x, y) => incident(x).length - incident(y).length || naturalCompare(x, y),
    )[0]!;
    const star = incident(target);
    const conductances = star.map((e) => 1 / e.r);
    const total = conductances.reduce((a, b) => a + b, 0);
    const neighbours = star.map((e) => (e.a === target ? e.b : e.a));
    edges = edges.filter((x) => !star.includes(x));
    const added: string[] = [];
    for (let i = 0; i < star.length; i += 1) {
      for (let j = i + 1; j < star.length; j += 1) {
        const r = total / (conductances[i]! * conductances[j]!);
        const label = `Δ(${star[i]!.label},${star[j]!.label})`;
        edges.push({ uid: uid++, label, a: neighbours[i]!, b: neighbours[j]!, r });
        added.push(`${label} = ${textQuantity(r, 'Ω')}`);
      }
    }
    record(
      star.length === 3 ? `Convert the star at node ${target} to a delta` : `Remove node ${target}`,
      `The resistors ${star.map((e) => e.label).join(', ')} meet at node ${target}, and no series or parallel combination applies. ${star.length === 3 ? 'Replace this star (Y) by an equivalent delta (Δ)' : 'Replace this star by resistors between each pair of its neighbours'}: each new resistor is (sum of products) / (the opposite resistor), here ${added.join('; ')}. The terminals see no difference.`,
      [`R_{ab} = \\frac{R_aR_b + R_bR_c + R_cR_a}{R_c}`],
    );
  }

  const direct = edges.filter((e) => [e.a, e.b].every(isPort));
  let resistance: number;
  if (direct.length === 0) {
    resistance = Number.POSITIVE_INFINITY;
    steps.push({
      id: 'open',
      kind: 'result',
      title: 'The terminals are not connected',
      text: 'No resistor path joins the two terminals, so R_eq is infinite (an open circuit).',
    });
  } else {
    resistance = direct[0]!.r;
    steps.push({
      id: 'result',
      kind: 'result',
      title: 'Equivalent resistance',
      text: `One resistor is left between the terminals: R_eq = ${textQuantity(resistance, 'Ω')}.`,
      latex: [`R_{eq} = ${texQuantity(resistance, 'Ω')}`],
      circuit: snapshot(),
      answer: { quantity: { value: resistance, unit: 'Ω' }, relTol: 1e-3 },
    });
  }
  return solved(resistance, steps, crossCheck(resistance, reference));
}

function crossCheck(resistance: number, reference: ReturnType<typeof testSourceResistance>) {
  if (!reference.ok) {
    return Number.isFinite(resistance)
      ? [
          checkRelative(
            'reduction.matches-mna',
            'The reduction agrees with the test-source solution',
            1,
            TOLERANCE.identity,
            'The test-source solution could not be computed.',
          ),
        ]
      : [];
  }
  return [
    checkRelative(
      'reduction.matches-mna',
      'The reduction agrees with the test-source solution',
      Number.isFinite(resistance) ? relative(resistance, reference.resistance) : 1,
      TOLERANCE.identity,
    ),
    checkRelative(
      'solves.verified',
      'The solve used for the check passed its own verification',
      reference.verified ? 0 : 1,
      0,
    ),
  ];
}

function solved(
  resistance: number,
  steps: Step[],
  checks: ReturnType<typeof crossCheck>,
): MethodResult {
  return {
    status: 'ok',
    method: 'equivalent-resistance',
    theory: {
      summary:
        'The equivalent resistance between two terminals is the single resistance that draws the same current for the same voltage. Resistors in series add. Resistors in parallel combine as the reciprocal of the sum of reciprocals. Networks that are neither are reduced with a star-delta conversion, or measured with a test source.',
      formulasLatex: [
        'R_{series} = R_1 + R_2',
        'R_{parallel} = \\frac{R_1 R_2}{R_1 + R_2}',
        'R_{eq} = \\frac{V_{test}}{I_{test}}',
      ],
    },
    steps,
    equations: [],
    unknowns: {},
    answer: { Req: { value: resistance, unit: 'Ω' } },
    verification: makeReport(checks),
    diagnostics: [],
    engineVersion: ENGINE_VERSION,
  };
}

/** A drawable circuit for the reduction so far. The negative terminal becomes ground. */
function snapshotOf(edges: Edge[], positive: NodeId, negative: NodeId): Circuit {
  const rename = (n: NodeId): NodeId =>
    n === negative ? GROUND_NODE : n === GROUND_NODE ? 'g0' : n;
  const nodes = new Set<NodeId>([GROUND_NODE, rename(positive)]);
  const elements = edges.map((e) => {
    nodes.add(rename(e.a));
    nodes.add(rename(e.b));
    return {
      id: e.label,
      type: 'resistor' as const,
      nodes: { A: rename(e.a), B: rename(e.b) },
      params: { resistance: e.r },
    };
  });
  return {
    id: 'reduction',
    ground: GROUND_NODE,
    nodes: [...nodes],
    elements,
    ports: [{ id: 'port', name: 'terminals', positive: rename(positive), negative: GROUND_NODE }],
    sourceMap: {},
    nodeLabels: {},
  };
}

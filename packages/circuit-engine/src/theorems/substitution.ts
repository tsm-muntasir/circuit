import { solveDC } from '../analysis/dc.ts';
import { makeCurrentSource, makeVoltageSource } from '../analysis/circuitOps.ts';
import type { Circuit, ElementId } from '../compile/circuit.ts';
import { DC_SUPPORTED_TYPES } from '../mna/assemble.ts';
import { COMPONENT_DEFS } from '../model/elements.ts';
import { texQuantity, textQuantity } from '../trace/latex.ts';
import type { Step } from '../trace/types.ts';
import { TOLERANCE, checkRelative, makeReport } from '../verify/report.ts';
import { ENGINE_VERSION } from '../version.ts';
import { worstDifference } from './compare.ts';
import { refuseTheorem } from './refusal.ts';
import type { TheoremResult } from './types.ts';

export interface SubstitutionRequest {
  elementId: ElementId;
  /** Replace the branch with a voltage source of its voltage, or a current source of its current. */
  as: 'voltage' | 'current';
}

const SUBSTITUTABLE = new Set(['resistor', 'capacitor', 'inductor', 'short', 'switch']);

/**
 * Substitution theorem: if the voltage across a branch (or the current in it) is known, the
 * branch can be replaced by an independent source of that voltage (or current), and nothing
 * else in the circuit changes, provided the new circuit still has a unique solution.
 */
export function solveSubstitution(circuit: Circuit, request: SubstitutionRequest): TheoremResult {
  const element = circuit.elements.find((e) => e.id === request.elementId);
  if (element === undefined)
    return refuseTheorem('substitution', 'not_applicable', [
      `The element "${request.elementId}" does not exist.`,
    ]);
  if (!SUBSTITUTABLE.has(element.type)) {
    return refuseTheorem('substitution', 'not_applicable', [
      `${element.id} (${element.type}) cannot be substituted. Choose a resistor, capacitor, inductor, short or switch.`,
    ]);
  }
  const nonlinear = circuit.elements.filter((e) => !DC_SUPPORTED_TYPES.has(e.type));
  if (nonlinear.length > 0) {
    return refuseTheorem(
      'substitution',
      'not_applicable',
      nonlinear.map((e) => `${e.id} (${e.type}) is not an element the solver supports.`),
    );
  }

  const original = solveDC(circuit);
  if (original.status === 'failed')
    return refuseTheorem(
      'substitution',
      'failed',
      ['The circuit cannot be solved.'],
      original.diagnostics,
    );
  const branch = original.elements[element.id]!;
  const [first, second] = COMPONENT_DEFS[element.type].terminals as readonly [
    string,
    string,
    ...string[],
  ];
  const nodeA = element.nodes[first]!;
  const nodeB = element.nodes[second]!;

  const replacement =
    request.as === 'voltage'
      ? makeVoltageSource(element.id, nodeA, nodeB, branch.voltage)
      : makeCurrentSource(element.id, nodeA, nodeB, branch.current);
  const substituted: Circuit = {
    ...circuit,
    elements: circuit.elements.map((e) => (e === element ? replacement : e)),
  };

  const after = solveDC(substituted);
  if (after.status === 'failed') {
    return refuseTheorem(
      'substitution',
      'not_applicable',
      [
        `With ${element.id} replaced by ${request.as === 'voltage' ? 'a voltage' : 'a current'} source, the circuit no longer has a unique solution. The theorem needs one.`,
      ],
      after.diagnostics,
    );
  }

  const diff = worstDifference(
    original,
    after,
    circuit.nodes,
    circuit.elements.map((e) => e.id),
  );
  const report = makeReport([
    checkRelative(
      'substitution.node-voltages',
      'Every node voltage is unchanged',
      diff.voltage,
      TOLERANCE.identity,
    ),
    checkRelative(
      'substitution.currents',
      'Every element current is unchanged',
      diff.current,
      TOLERANCE.identity,
    ),
    checkRelative(
      'solves.verified',
      'Both solves used passed their own verification',
      original.verification.verified && after.verification.verified ? 0 : 1,
      0,
    ),
  ]);

  const knownText =
    request.as === 'voltage'
      ? `${element.id} has ${textQuantity(branch.voltage, 'V')} across it, so it can be replaced by a ${textQuantity(branch.voltage, 'V')} voltage source.`
      : `${element.id} carries ${textQuantity(branch.current, 'A')}, so it can be replaced by a ${textQuantity(branch.current, 'A')} current source.`;
  const steps: Step[] = [
    {
      id: 'known',
      kind: 'solve',
      title: `Voltage and current of ${element.id}`,
      text: `Solve the original circuit. ${element.id} has V = ${textQuantity(branch.voltage, 'V')} across it and I = ${textQuantity(branch.current, 'A')} through it.`,
      latex: [
        `V_{${element.id}} = ${texQuantity(branch.voltage, 'V')} \\qquad I_{${element.id}} = ${texQuantity(branch.current, 'A')}`,
      ],
      highlight: { elementIds: [element.id] },
      circuit,
    },
    {
      id: 'substitute',
      kind: 'substitute',
      title: 'Substitute a source',
      text: knownText,
      circuit: substituted,
      highlight: { elementIds: [element.id] },
    },
    {
      id: 'verification',
      kind: 'check',
      title: 'Verification',
      text: report.verified
        ? 'Solving the new circuit gives exactly the same voltage at every node and the same current in every element.'
        : `Verification FAILED: ${report.checks
            .filter((c) => !c.passed)
            .map((c) => c.label)
            .join('; ')}.`,
    },
  ];

  return {
    status: 'ok',
    theorem: 'substitution',
    theory: {
      summary:
        'Substitution theorem: a branch whose voltage or current is known can be replaced by an independent voltage or current source of that value, and all other voltages and currents in the circuit stay the same, as long as the new circuit has a unique solution.',
      formulasLatex: [
        'V_b \\rightarrow \\text{voltage source } V_b',
        'I_b \\rightarrow \\text{current source } I_b',
      ],
    },
    interpretation: knownText,
    steps,
    answer: {
      voltage: { value: branch.voltage, unit: 'V' },
      current: { value: branch.current, unit: 'A' },
    },
    equivalent: substituted,
    verification: report,
    diagnostics: [],
    engineVersion: ENGINE_VERSION,
  };
}

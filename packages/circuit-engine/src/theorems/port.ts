import { solveDC } from '../analysis/dc.ts';
import type { DCSolved } from '../analysis/types.ts';
import {
  deactivateSources,
  makeCurrentSource,
  makeResistor,
  makeVoltageSource,
  withElements,
  withoutElement,
} from '../analysis/circuitOps.ts';
import type { Circuit, ElementId, NodeId } from '../compile/circuit.ts';
import { createDiagnostic } from '../diagnostics/diagnostics.ts';
import type { Diagnostic } from '../diagnostics/diagnostics.ts';
import { DC_SUPPORTED_TYPES } from '../mna/assemble.ts';
import { COMPONENT_DEFS } from '../model/elements.ts';
import { NOISE_FLOOR, TOLERANCE, checkRelative } from '../verify/report.ts';
import type { VerificationCheck } from '../verify/report.ts';
import { textQuantity } from '../trace/latex.ts';

/**
 * What every port theorem needs: the open-circuit voltage, the equivalent resistance and the
 * short-circuit current seen at a pair of terminals, found with the full MNA solver, and
 * checks that the resulting equivalent circuit really behaves like the original.
 */

export interface PortSpec {
  positive: NodeId;
  negative: NodeId;
  /** An element across the port to remove before analysis (the load). It must be a resistor. */
  loadElementId?: ElementId;
}

export interface PortAnalysis {
  port: PortSpec;
  /** The circuit as given. */
  original: Circuit;
  /** The circuit with the load removed. */
  open: Circuit;
  load?: { id: ElementId; resistance: number };
  /** Open-circuit solution, and `V(positive) - V(negative)` in it. */
  openSolution: DCSolved;
  vth: number;
  /** Equivalent resistance. May be zero or negative (negative arises with dependent sources). */
  rth: number;
  /** Network with independent sources off and a 1 A test source across the port. */
  testCircuit: Circuit;
  testSolution: DCSolved;
  hasDependentSources: boolean;
  /** Port voltage of the ORIGINAL network with a resistor of each value across the port. Used to test equivalents. */
  loadPoints: { resistance: number; voltage: number }[];
  /** Short-circuit current from positive to negative, when the short circuit can be solved. */
  shortCircuit?: { circuit: Circuit; solution: DCSolved; current: number };
  /** The reason there is no short-circuit current, when there is none. */
  noShortCircuitReason?: string;
  checks: VerificationCheck[];
}

export type PortOutcome =
  | { ok: true; analysis: PortAnalysis }
  | {
      ok: false;
      status: 'not_applicable' | 'failed';
      reasons: string[];
      diagnostics: Diagnostic[];
    };

export const TEST_SOURCE_ID = 'TEST_I';
export const AMMETER_ID = 'ISC_AMM';
const TEST_LOAD_ID = 'LOAD_T';

function notApplicable(reasons: string[]): PortOutcome {
  return {
    ok: false,
    status: 'not_applicable',
    reasons,
    diagnostics: reasons.map((reason) => createDiagnostic('E_THEOREM_NOT_APPLICABLE', reason)),
  };
}

function failure(reasons: string[], diagnostics: Diagnostic[]): PortOutcome {
  return { ok: false, status: 'failed', reasons, diagnostics };
}

const DEPENDENT = new Set(['vcvs', 'vccs', 'ccvs', 'cccs']);

/** Relative difference, treating two values below the noise floor as equal. */
function relativeDifference(a: number, b: number): number {
  const scale = Math.max(Math.abs(a), Math.abs(b));
  return scale <= NOISE_FLOOR ? 0 : Math.abs(a - b) / scale;
}

function voltageScale(solved: { nodeVoltages: Record<string, number> }): number {
  return Math.max(0, ...Object.values(solved.nodeVoltages).map(Math.abs));
}

function identityError(a: number, b: number, voltageFloor: number): number {
  const scale = Math.max(Math.abs(a), Math.abs(b));
  return scale <= Math.max(NOISE_FLOOR, 1e-12 * voltageFloor) ? 0 : Math.abs(a - b) / scale;
}

export function analysePort(circuit: Circuit, port: PortSpec): PortOutcome {
  // 1. Is the theorem applicable? Linear elements only, and a sensible port.
  const reasons: string[] = [];
  for (const element of circuit.elements) {
    if (!DC_SUPPORTED_TYPES.has(element.type)) {
      reasons.push(
        `${element.id} (${COMPONENT_DEFS[element.type].label}) is not a linear element the solver supports yet, and the theorem only holds for linear circuits.`,
      );
    }
  }
  for (const node of [port.positive, port.negative]) {
    if (!circuit.nodes.includes(node))
      reasons.push(`The port node "${node}" does not exist in the circuit.`);
  }
  if (port.positive === port.negative) reasons.push('The two port terminals are the same node.');

  let load: PortAnalysis['load'];
  let open = circuit;
  if (port.loadElementId !== undefined) {
    const element = circuit.elements.find((e) => e.id === port.loadElementId);
    if (element === undefined) {
      reasons.push(`The load ${port.loadElementId} does not exist.`);
    } else if (element.type !== 'resistor') {
      reasons.push(
        `The load ${element.id} must be a resistor in a DC analysis, not a ${COMPONENT_DEFS[element.type].label.toLowerCase()}.`,
      );
    } else {
      const ends = new Set([element.nodes['A'], element.nodes['B']]);
      if (!ends.has(port.positive) || !ends.has(port.negative)) {
        reasons.push(`The load ${element.id} is not connected between the two port terminals.`);
      } else {
        load = { id: element.id, resistance: element.params['resistance'] as number };
        open = withoutElement(circuit, element.id);
      }
    }
  }
  if (reasons.length > 0) return notApplicable(reasons);

  const checks: VerificationCheck[] = [];

  // 2. Open-circuit voltage.
  const openResult = solveDC(open);
  if (openResult.status === 'failed') {
    return failure(
      [
        'The open-circuit voltage at the port is undefined, so there is no Thevenin equivalent. This happens when an ideal current source drives the port with no other path.',
      ],
      openResult.diagnostics,
    );
  }
  const vth = openResult.nodeVoltages[port.positive]! - openResult.nodeVoltages[port.negative]!;

  // 3. Equivalent resistance, by driving the port with a 1 A test source while the independent
  //    sources are off. Dependent sources stay on, so this is correct for circuits that have them.
  const testCircuit = withElements(
    deactivateSources(open),
    makeCurrentSource(TEST_SOURCE_ID, port.negative, port.positive, 1), // pushes 1 A into the positive terminal
  );
  const testResult = solveDC(testCircuit);
  if (testResult.status === 'failed') {
    return failure(['The equivalent resistance could not be found.'], testResult.diagnostics);
  }
  const rth = testResult.nodeVoltages[port.positive]! - testResult.nodeVoltages[port.negative]!;

  // 4. Short-circuit current: an ammeter (a 0 V source) across the port.
  let shortCircuit: PortAnalysis['shortCircuit'];
  let noShortCircuitReason: string | undefined;
  const shortedCircuit = withElements(
    open,
    makeVoltageSource(AMMETER_ID, port.positive, port.negative, 0),
  );
  const shortResult = solveDC(shortedCircuit);
  if (shortResult.status === 'ok') {
    shortCircuit = {
      circuit: shortedCircuit,
      solution: shortResult,
      current: shortResult.elements[AMMETER_ID]!.current,
    };
  } else {
    noShortCircuitReason =
      'Shorting the port is not possible: the port behaves like an ideal voltage source, so the short-circuit current is infinite.';
  }

  const hasDependentSources = open.elements.some((e) => DEPENDENT.has(e.type));

  // 5. Verification.
  const underlying = [
    openResult,
    testResult,
    ...(shortResult.status === 'ok' ? [shortResult] : []),
  ];
  checks.push(
    checkRelative(
      'solves.verified',
      'Every network solve used here passed its own verification',
      underlying.every((s) => s.verification.verified) ? 0 : 1,
      0,
    ),
  );
  if (shortCircuit !== undefined && rth !== 0) {
    checks.push(
      checkRelative(
        'identity.vth-in-rth',
        'Vth = In × Rth',
        // A port that is exactly balanced has Vth = 0 and In = 0 up to rounding. Differences below 1e-12 of the
        // largest voltage in the circuit are rounding, not disagreement.
        identityError(vth, shortCircuit.current * rth, voltageScale(openResult)),
        TOLERANCE.identity,
      ),
    );
  }

  // The equivalent must behave like the original for several loads.
  const scale = rth === 0 ? 1 : Math.abs(rth);
  const loadPoints: PortAnalysis['loadPoints'] = [];
  const loads = [
    ...new Set([0.37 * scale, 1.7 * scale, 3.1 * scale, ...(load ? [load.resistance] : [])]),
  ];
  for (const resistance of loads) {
    const label = `The Thevenin equivalent and the original agree with a ${textQuantity(resistance, 'Ω')} load`;
    if (Math.abs(rth + resistance) <= 1e-9 * Math.max(Math.abs(rth), resistance)) continue;
    const full = solveDC(
      withElements(open, makeResistor(TEST_LOAD_ID, port.positive, port.negative, resistance)),
    );
    if (full.status === 'failed') {
      checks.push(
        checkRelative(
          `equivalence.${resistance}`,
          label,
          1,
          TOLERANCE.identity,
          'The original could not be solved with this load.',
        ),
      );
      continue;
    }
    const original = full.nodeVoltages[port.positive]! - full.nodeVoltages[port.negative]!;
    loadPoints.push({ resistance, voltage: original });
    const equivalent = (vth * resistance) / (rth + resistance);
    checks.push(
      checkRelative(
        `equivalence.${resistance}`,
        label,
        relativeDifference(original, equivalent),
        TOLERANCE.identity,
      ),
    );
  }

  const analysis: PortAnalysis = {
    port,
    original: circuit,
    open,
    openSolution: openResult,
    vth,
    rth,
    testCircuit,
    testSolution: testResult,
    hasDependentSources,
    loadPoints,
    checks,
  };
  if (load !== undefined) analysis.load = load;
  if (shortCircuit !== undefined) analysis.shortCircuit = shortCircuit;
  if (noShortCircuitReason !== undefined) analysis.noShortCircuitReason = noShortCircuitReason;
  return { ok: true, analysis };
}

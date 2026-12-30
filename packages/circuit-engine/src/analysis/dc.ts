import { GROUND_NODE } from '../compile/circuit.ts';
import type { Circuit, Element, ElementId, NodeId } from '../compile/circuit.ts';
import { createDiagnostic } from '../diagnostics/diagnostics.ts';
import type { Diagnostic } from '../diagnostics/diagnostics.ts';
import { conditionEstimate, factorize, solveRefined } from '../linalg/lu.ts';
import { assembleDC, dcValue, terminalCurrents, unknownName } from '../mna/assemble.ts';
import { COMPONENT_DEFS } from '../model/elements.ts';
import { checkDcStructure } from '../structure/dc.ts';
import { NOISE_FLOOR, TOLERANCE, checkRelative, makeReport } from '../verify/report.ts';
import type { VerificationCheck } from '../verify/report.ts';
import { ENGINE_VERSION } from '../version.ts';
import type { DCResult, ElementResult } from './types.ts';

/** How many times machine epsilon, times the voltages involved, a computed resistor current may be off by. */
const ROUNDOFF_FACTOR = 16;

function failed(diagnostics: Diagnostic[]): DCResult {
  return { status: 'failed', diagnostics, engineVersion: ENGINE_VERSION };
}

export interface DCOptions {
  /**
   * `false` leaves out the verification of the result, for the solves that are steps of another solve. The report then says
   * that it was not checked and is never `verified`. Default `true`.
   */
  check?: boolean;
}

/**
 * DC operating point by Modified Nodal Analysis.
 *
 * Capacitors are open and inductors are short. AC sources contribute their DC offset only.
 * The result carries its own verification: KCL at every node, voltage-defined elements
 * satisfying their definitions, power balance, the linear-system residual and the
 * condition number. `verification.verified` is true only if all of them pass.
 */
export function solveDC(circuit: Circuit, options: DCOptions = {}): DCResult {
  const structural = checkDcStructure(circuit);
  if (structural.length > 0) return failed(structural);

  const system = assembleDC(circuit);
  const { size } = system;

  let x: Float64Array = new Float64Array(0);
  let relativeResidual = 0;
  let condition = { value: 1, exact: true };
  if (size > 0) {
    const factored = factorize(system.a, size);
    if (!factored.ok) {
      const unknown = unknownName(system.unknowns[factored.column]!);
      return failed([
        createDiagnostic(
          'E_ZERO_DETERMINANT',
          `The equations cannot be solved: ${unknown} is not determined by the rest of the circuit.`,
          {
            suggestion:
              'Look for a part with no feedback path (an op-amp without feedback), a node that nothing fixes, or sources that contradict each other.',
          },
        ),
      ]);
    }
    const solved = solveRefined(factored.factorization, system.a, system.b);
    x = solved.x;
    relativeResidual = solved.relativeResidual;
    condition = conditionEstimate(factored.factorization);
  }
  if (!x.every(Number.isFinite)) {
    return failed([
      createDiagnostic(
        'E_ZERO_DETERMINANT',
        'The solution contains values that are not finite numbers.',
      ),
    ]);
  }

  const nodeVoltages: Record<NodeId, number> = { [GROUND_NODE]: 0 };
  for (const [node, index] of system.nodeIndex) nodeVoltages[node] = x[index]!;
  const voltage = (node: NodeId): number => nodeVoltages[node]!;

  const byId = new Map(circuit.elements.map((e) => [e.id, e]));
  const firstTerminal = (element: Element): string => COMPONENT_DEFS[element.type].terminals[0]!;
  const controllerValue = (id: ElementId): number => {
    const controller = byId.get(id)!;
    return terminalCurrents(controller, system, x, voltage, () => 0)[firstTerminal(controller)]!;
  };

  const elements: Record<ElementId, ElementResult> = {};
  let delivered = 0;
  let absorbed = 0;
  for (const element of circuit.elements) {
    const currents = terminalCurrents(element, system, x, voltage, controllerValue);
    const voltages: Record<string, number> = {};
    let power = 0;
    for (const terminal of Object.keys(element.nodes)) {
      voltages[terminal] = voltage(element.nodes[terminal]!);
      power += voltages[terminal]! * (currents[terminal] ?? 0);
    }
    const [first, second] = COMPONENT_DEFS[element.type].terminals as readonly [
      string,
      string,
      ...string[],
    ];
    elements[element.id] = {
      id: element.id,
      type: element.type,
      terminalVoltages: voltages,
      terminalCurrents: currents,
      voltage: voltages[first]! - voltages[second]!,
      current: currents[first]!,
      power,
    };
    if (power < 0) delivered -= power;
    else absorbed += power;
  }

  // An iteration of a larger solve (the Newton loop) is checked once, at the end, against the exact device equations. Checking
  // each iteration repeats the work of the whole solve (it was 60% of the time of a circuit of 200 diodes) for a result nobody reads.
  const report =
    options.check === false
      ? makeReport([
          {
            id: 'not-checked',
            label: 'Not checked: one step of a larger solve, which is checked as a whole',
            passed: false,
            error: Number.NaN,
            tolerance: 0,
          },
        ])
      : makeReport(verify(circuit, elements, nodeVoltages, relativeResidual, condition.value));
  const diagnostics: Diagnostic[] = [];
  if (!report.verified && options.check !== false) {
    const failedChecks = report.checks.filter((c) => !c.passed).map((c) => c.label);
    diagnostics.push(
      createDiagnostic(
        'W_ILL_CONDITIONED',
        `The result did not pass verification: ${failedChecks.join('; ')}. This usually means the circuit mixes very large and very small values, so small currents are lost in rounding.`,
        { suggestion: 'Treat the values as approximate, or rescale the circuit.' },
      ),
    );
  }

  return {
    status: 'ok',
    nodeVoltages,
    elements,
    totals: { delivered, absorbed },
    verification: report,
    condition,
    diagnostics,
    engineVersion: ENGINE_VERSION,
  };
}

function verify(
  circuit: Circuit,
  elements: Record<ElementId, ElementResult>,
  nodeVoltages: Record<NodeId, number>,
  relativeResidual: number,
  condition: number,
): VerificationCheck[] {
  const checks: VerificationCheck[] = [];

  // 1. Kirchhoff's current law at every node except ground. The ground equation is redundant,
  //    and ideal op-amps and amplifiers return their output current through an unmodelled supply.
  // A node whose currents are all below 1e-12 of the circuit's largest current carries numerical
  // noise, not a real current, so its imbalance is not held against the result.
  let largestCurrent = 0;
  for (const r of Object.values(elements)) {
    for (const current of Object.values(r.terminalCurrents))
      largestCurrent = Math.max(largestCurrent, Math.abs(current));
  }
  const noise = Math.max(NOISE_FLOOR, 1e-12 * largestCurrent);
  let worstKcl = 0;
  for (const node of circuit.nodes) {
    if (node === GROUND_NODE) continue;
    let sum = 0;
    let scale = 0;
    // A resistor's current is (Va - Vb) / R, and each voltage is only known to a rounding error. Where two voltages
    // agree to the last digit, the current is that rounding divided by R. This is the size of that error.
    let roundoff = 0;
    for (const element of circuit.elements) {
      for (const [terminal, at] of Object.entries(element.nodes)) {
        if (at !== node) continue;
        const current = elements[element.id]!.terminalCurrents[terminal] ?? 0;
        sum += current;
        scale += Math.abs(current);
        if (element.type === 'resistor') {
          const va = Math.abs(nodeVoltages[element.nodes['A']!] ?? 0);
          const vb = Math.abs(nodeVoltages[element.nodes['B']!] ?? 0);
          roundoff +=
            (ROUNDOFF_FACTOR * Number.EPSILON * (va + vb)) /
            (element.params['resistance'] as number);
        }
      }
    }
    // An imbalance is rounding, and is not held against the result, only if both hold: it is no larger than the
    // rounding error of the currents that meet here, and it is within the check's own tolerance of the circuit's
    // largest current. The second condition keeps a circuit whose real currents are lost in rounding (a 1 nohm
    // resistor beside a 1 Gohm one) unverified. Found by the nightly search of 100,000 networks: nodes held at one
    // voltage by 1 ohm resistors carry currents of a few 1e-15 A that do not cancel.
    const allowance = Math.min(roundoff, TOLERANCE.kcl * largestCurrent);
    const relative =
      Math.abs(sum) <= Math.max(noise, allowance) || scale === 0 ? 0 : Math.abs(sum) / scale;
    worstKcl = Math.max(worstKcl, relative);
  }
  checks.push(
    checkRelative('kcl', "Kirchhoff's current law holds at every node", worstKcl, TOLERANCE.kcl),
  );

  // 2. Elements that define a voltage satisfy their definition.
  const voltageScale = Math.max(NOISE_FLOOR, ...Object.values(nodeVoltages).map(Math.abs));
  let worstConstraint = 0;
  const controllerCurrent = (id: ElementId): number => {
    const r = elements[id]!;
    return r.current;
  };
  for (const element of circuit.elements) {
    const r = elements[element.id]!;
    const v = (terminal: string): number => r.terminalVoltages[terminal]!;
    let actual = 0;
    let defined = 0;
    switch (element.type) {
      case 'dc_voltage':
      case 'ac_voltage':
        actual = v('P') - v('N');
        defined = dcValue(element);
        break;
      case 'inductor':
      case 'short':
        actual = v('A') - v('B');
        break;
      case 'switch':
        if (element.params['closed'] === true) actual = v('A') - v('B');
        break;
      case 'coupled_inductors':
        actual = Math.max(Math.abs(v('A1') - v('B1')), Math.abs(v('A2') - v('B2')));
        break;
      case 'vcvs':
        actual = v('P') - v('N');
        defined = (element.params['gain'] as number) * (v('CP') - v('CN'));
        break;
      case 'ccvs':
        actual = v('P') - v('N');
        defined =
          (element.params['transresistance'] as number) *
          controllerCurrent(element.control!.elementId);
        break;
      case 'amplifier_ideal':
        actual = v('OUT');
        defined = (element.params['gain'] as number) * v('IN');
        break;
      case 'opamp_ideal':
        actual = v('INP') - v('INN');
        break;
      default:
        continue;
    }
    worstConstraint = Math.max(worstConstraint, Math.abs(actual - defined) / voltageScale);
  }
  checks.push(
    checkRelative(
      'constraints',
      'Sources and other voltage-defined parts have exactly the voltage they define',
      worstConstraint,
      TOLERANCE.constraint,
    ),
  );

  // 3. Power balance: the sum of absorbed power over all elements is zero.
  let net = 0;
  let magnitude = 0;
  for (const r of Object.values(elements)) {
    net += r.power;
    magnitude += Math.abs(r.power);
  }
  const powerError = magnitude === 0 ? 0 : Math.abs(net) / magnitude;
  checks.push(
    checkRelative('power', 'Power delivered equals power absorbed', powerError, TOLERANCE.power),
  );

  // 4. The linear system is solved accurately.
  checks.push(
    checkRelative(
      'residual',
      'The matrix equations are satisfied (relative residual)',
      relativeResidual,
      TOLERANCE.residual,
    ),
  );

  // 5. The system is not close to singular.
  checks.push(
    checkRelative(
      'condition',
      'The system is well conditioned (scaled condition number)',
      condition,
      TOLERANCE.condition,
    ),
  );
  return checks;
}

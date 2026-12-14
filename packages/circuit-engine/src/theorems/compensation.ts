import { solveDC } from '../analysis/dc.ts';
import { deactivateSources, makeResistor, makeVoltageSource } from '../analysis/circuitOps.ts';
import type { Circuit, ElementId } from '../compile/circuit.ts';
import { DC_SUPPORTED_TYPES } from '../mna/assemble.ts';
import { texQuantity, textQuantity } from '../trace/latex.ts';
import type { Step } from '../trace/types.ts';
import { NOISE_FLOOR, TOLERANCE, checkRelative, makeReport } from '../verify/report.ts';
import { ENGINE_VERSION } from '../version.ts';
import { freshNode } from './compare.ts';
import { refuseTheorem } from './refusal.ts';
import type { TheoremResult } from './types.ts';

export interface CompensationRequest {
  resistorId: ElementId;
  newResistance: number;
}

/**
 * Compensation theorem: when one resistor R changes by ΔR, every voltage and current in a linear
 * circuit changes by the amount a single "compensating" voltage source Vc = ΔR × I would cause,
 * with all the independent sources switched off. I is the current in R before the change, and
 * the source sits in series with the changed resistor, opposing I.
 */
export function solveCompensation(circuit: Circuit, request: CompensationRequest): TheoremResult {
  const resistor = circuit.elements.find((e) => e.id === request.resistorId);
  if (resistor === undefined)
    return refuseTheorem('compensation', 'not_applicable', [
      `The resistor "${request.resistorId}" does not exist.`,
    ]);
  if (resistor.type !== 'resistor')
    return refuseTheorem('compensation', 'not_applicable', [`${resistor.id} must be a resistor.`]);
  if (!(request.newResistance > 0) || !Number.isFinite(request.newResistance)) {
    return refuseTheorem('compensation', 'not_applicable', [
      'The new resistance must be a positive, finite number.',
    ]);
  }
  const nonlinear = circuit.elements.filter((e) => !DC_SUPPORTED_TYPES.has(e.type));
  if (nonlinear.length > 0) {
    return refuseTheorem(
      'compensation',
      'not_applicable',
      nonlinear.map((e) => `${e.id} (${e.type}) is not a linear element the solver supports.`),
    );
  }

  const before = solveDC(circuit);
  if (before.status === 'failed')
    return refuseTheorem(
      'compensation',
      'failed',
      ['The original circuit cannot be solved.'],
      before.diagnostics,
    );

  const r = resistor.params['resistance'] as number;
  const rNew = request.newResistance;
  const delta = rNew - r;
  const current = before.elements[resistor.id]!.current; // from terminal A to B
  const vc = delta * current;

  // Direct answer for the changed circuit, which the theorem must reproduce.
  const changed: Circuit = {
    ...circuit,
    elements: circuit.elements.map((e) =>
      e === resistor ? makeResistor(e.id, e.nodes['A']!, e.nodes['B']!, rNew) : e,
    ),
  };
  const direct = solveDC(changed);
  if (direct.status === 'failed')
    return refuseTheorem(
      'compensation',
      'failed',
      ['The circuit with the new resistance cannot be solved.'],
      direct.diagnostics,
    );

  // The incremental circuit: independent sources off, the changed resistor in series with Vc opposing I.
  const mid = freshNode(circuit, 'cx');
  const a = resistor.nodes['A']!;
  const b = resistor.nodes['B']!;
  const compensating: Circuit = {
    ...deactivateSources(circuit),
    nodes: [...circuit.nodes, mid],
    elements: deactivateSources(circuit)
      .elements.map((e) =>
        e === resistor || e.id === resistor.id ? makeResistor(e.id, a, mid, rNew) : e,
      )
      .concat(makeVoltageSource('Vc', mid, b, vc)),
  };
  const incremental = solveDC(compensating);
  if (incremental.status === 'failed')
    return refuseTheorem(
      'compensation',
      'failed',
      ['The compensation circuit cannot be solved.'],
      incremental.diagnostics,
    );

  const newCurrent = current + incremental.elements[resistor.id]!.current;
  const deltaCurrent = incremental.elements[resistor.id]!.current;

  // Verification: original + change = direct solution, at every node and element.
  const voltageScale = Math.max(
    NOISE_FLOOR,
    ...circuit.nodes.map((n) => Math.abs(direct.nodeVoltages[n]!)),
  );
  const currentScale = Math.max(
    NOISE_FLOOR,
    ...circuit.elements.map((e) => Math.abs(direct.elements[e.id]!.current)),
  );
  const voltageError = Math.max(
    0,
    ...circuit.nodes.map(
      (n) =>
        Math.abs(before.nodeVoltages[n]! + incremental.nodeVoltages[n]! - direct.nodeVoltages[n]!) /
        voltageScale,
    ),
  );
  const currentError = Math.max(
    0,
    ...circuit.elements.map(
      (e) =>
        Math.abs(
          before.elements[e.id]!.current +
            incremental.elements[e.id]!.current -
            direct.elements[e.id]!.current,
        ) / currentScale,
    ),
  );
  const report = makeReport([
    checkRelative(
      'compensation.node-voltages',
      'Original voltages plus the changes equal the voltages of the changed circuit',
      voltageError,
      TOLERANCE.identity,
    ),
    checkRelative(
      'compensation.currents',
      'Original currents plus the changes equal the currents of the changed circuit',
      currentError,
      TOLERANCE.identity,
    ),
    checkRelative(
      'solves.verified',
      'Every solve used passed its own verification',
      [before, direct, incremental].every((s) => s.verification.verified) ? 0 : 1,
      0,
    ),
  ]);

  const steps: Step[] = [
    {
      id: 'before',
      kind: 'solve',
      title: `Current in ${resistor.id} before the change`,
      text: `Solve the original circuit. ${resistor.id} = ${textQuantity(r, 'Ω')} carries I = ${textQuantity(current, 'A')} from ${a} to ${b}.`,
      latex: [`I = ${texQuantity(current, 'A')}`],
      answer: { quantity: { value: current, unit: 'A' }, relTol: 1e-3 },
      circuit,
    },
    {
      id: 'compensating',
      kind: 'solve',
      title: 'Compensating voltage',
      text: `${resistor.id} changes from ${textQuantity(r, 'Ω')} to ${textQuantity(rNew, 'Ω')}, so ΔR = ${textQuantity(delta, 'Ω')}. The compensating source is V_c = ΔR × I = ${textQuantity(delta, 'Ω')} × ${textQuantity(current, 'A')} = ${textQuantity(vc, 'V')}, placed in series with the new resistor and opposing the current I.`,
      latex: [
        `\\Delta R = ${texQuantity(delta, 'Ω')} \\qquad V_c = \\Delta R \\cdot I = ${texQuantity(vc, 'V')}`,
      ],
      answer: { quantity: { value: vc, unit: 'V' }, relTol: 1e-3 },
    },
    {
      id: 'incremental',
      kind: 'transform',
      title: 'Circuit for the changes',
      text: 'Switch off all the independent sources, keep the dependent sources, use the new resistance, and add V_c in series with it. Solving this circuit gives the CHANGE in every voltage and current.',
      circuit: compensating,
      highlight: { elementIds: [resistor.id, 'Vc'] },
    },
    {
      id: 'change',
      kind: 'solve',
      title: `Change in the current in ${resistor.id}`,
      text: `In this circuit ${resistor.id} carries ΔI = ${textQuantity(deltaCurrent, 'A')}. The new current is I + ΔI = ${textQuantity(current, 'A')} + ${textQuantity(deltaCurrent, 'A')} = ${textQuantity(newCurrent, 'A')}.`,
      latex: [`I_{new} = I + \\Delta I = ${texQuantity(newCurrent, 'A')}`],
      answer: { quantity: { value: newCurrent, unit: 'A' }, relTol: 1e-3 },
    },
    {
      id: 'verification',
      kind: 'check',
      title: 'Verification',
      text: report.verified
        ? 'Adding the changes to the original values gives exactly what solving the changed circuit directly gives, at every node and element.'
        : `Verification FAILED: ${report.checks
            .filter((c) => !c.passed)
            .map((c) => c.label)
            .join('; ')}.`,
    },
  ];

  return {
    status: 'ok',
    theorem: 'compensation',
    theory: {
      summary:
        'Compensation theorem: if the resistance of a branch changes by ΔR, the changes in all branch voltages and currents equal those produced by a voltage source V_c = ΔR × I (I is the original branch current) placed in the branch, opposing I, with all the independent sources switched off.',
      formulasLatex: ['V_c = \\Delta R \\cdot I', 'x_{new} = x_{old} + \\Delta x'],
    },
    interpretation: `Changing ${resistor.id} from ${textQuantity(r, 'Ω')} to ${textQuantity(rNew, 'Ω')} changes its current from ${textQuantity(current, 'A')} to ${textQuantity(newCurrent, 'A')}.`,
    steps,
    answer: {
      deltaR: { value: delta, unit: 'Ω' },
      Vc: { value: vc, unit: 'V' },
      Iold: { value: current, unit: 'A' },
      deltaI: { value: deltaCurrent, unit: 'A' },
      Inew: { value: newCurrent, unit: 'A' },
    },
    equivalent: compensating,
    verification: report,
    diagnostics: [],
    engineVersion: ENGINE_VERSION,
  };
}

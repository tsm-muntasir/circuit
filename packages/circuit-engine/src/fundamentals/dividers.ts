import { solveDC } from '../analysis/dc.ts';
import { parallelCircuit, seriesCircuit } from './circuits.ts';
import { texQuantity, textQuantity } from '../trace/latex.ts';
import type { Step } from '../trace/types.ts';
import { NOISE_FLOOR, TOLERANCE, checkRelative, makeReport } from '../verify/report.ts';
import { ENGINE_VERSION } from '../version.ts';
import { failedFundamental } from './failure.ts';
import type { FundamentalResult } from './types.ts';

function validResistances(values: readonly number[]): string[] {
  const reasons: string[] = [];
  if (values.length < 2) reasons.push('A divider needs at least two resistors.');
  if (values.some((r) => !(r > 0) || !Number.isFinite(r)))
    reasons.push('Every resistance must be a positive, finite number.');
  return reasons;
}

const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);

function relative(a: number, b: number): number {
  const scale = Math.max(Math.abs(a), Math.abs(b));
  return scale <= NOISE_FLOOR ? 0 : Math.abs(a - b) / scale;
}

export interface VoltageDividerInput {
  /** Voltage across the whole series string, positive in the direction the resistors are listed. */
  voltage: number;
  resistances: readonly number[];
  /** Index of the resistor whose voltage is wanted (0 is the first). */
  target: number;
}

/**
 * Voltage divider rule: in a series string, each resistor takes a share of the total voltage
 * in proportion to its resistance. The result is checked by solving the actual circuit.
 */
export function voltageDivider(input: VoltageDividerInput): FundamentalResult {
  const reasons = validResistances(input.resistances);
  if (
    !Number.isInteger(input.target) ||
    input.target < 0 ||
    input.target >= input.resistances.length
  ) {
    reasons.push('The target resistor does not exist.');
  }
  if (!Number.isFinite(input.voltage)) reasons.push('The voltage must be a finite number.');
  if (reasons.length > 0) return failedFundamental('voltage-divider', reasons);

  const { voltage, resistances, target } = input;
  const total = sum(resistances);
  const current = voltage / total;
  const shares = resistances.map((r) => (voltage * r) / total);
  const rk = resistances[target]!;
  const vk = shares[target]!;

  const steps: Step[] = [
    {
      id: 'series',
      kind: 'identify',
      title: 'Identify the series string',
      text: `${resistances.length} resistors in series carry the same current, so the total resistance is their sum: R_total = ${textQuantity(total, 'Ω')}.`,
      latex: [
        `R_{total} = ${resistances.map((r) => texQuantity(r, 'Ω')).join(' + ')} = ${texQuantity(total, 'Ω')}`,
      ],
    },
    {
      id: 'rule',
      kind: 'solve',
      title: `Voltage across R${target + 1}`,
      text: `Voltage divider rule: V_k = V × R_k / R_total = ${textQuantity(voltage, 'V')} × ${textQuantity(rk, 'Ω')} / ${textQuantity(total, 'Ω')} = ${textQuantity(vk, 'V')}.`,
      latex: [
        `V_{${target + 1}} = V \\frac{R_{${target + 1}}}{R_{total}} = ${texQuantity(voltage, 'V')} \\cdot \\frac{${texQuantity(rk, 'Ω')}}{${texQuantity(total, 'Ω')}} = ${texQuantity(vk, 'V')}`,
      ],
      answer: { quantity: { value: vk, unit: 'V' }, relTol: 1e-3 },
    },
  ];

  // Verification: build the circuit and let the MNA solver find every resistor voltage.
  const solved = solveDC(seriesCircuit(voltage, resistances));
  let error = 1;
  let solverVerified = false;
  if (solved.status === 'ok') {
    solverVerified = solved.verification.verified;
    error = Math.max(
      ...resistances.map((_, k) => relative(shares[k]!, solved.elements[`R${k + 1}`]!.voltage)),
    );
  }
  const report = makeReport([
    checkRelative(
      'divider.matches-circuit',
      'Every resistor voltage matches a full solution of the circuit',
      error,
      TOLERANCE.identity,
    ),
    checkRelative(
      'divider.shares-add-up',
      'The voltages across the resistors add up to the source voltage',
      relative(sum(shares), voltage),
      TOLERANCE.identity,
    ),
    checkRelative(
      'solves.verified',
      'The circuit solve used for the check passed its own verification',
      solverVerified ? 0 : 1,
      0,
    ),
  ]);
  steps.push({
    id: 'verification',
    kind: 'check',
    title: 'Verification',
    text: report.verified
      ? 'The voltages across all the resistors add up to the source, and a full circuit solution agrees.'
      : 'Verification FAILED.',
  });

  return {
    status: 'ok',
    topic: 'voltage-divider',
    answer: {
      voltage: { value: vk, unit: 'V' },
      current: { value: current, unit: 'A' },
      totalResistance: { value: total, unit: 'Ω' },
    },
    steps,
    verification: report,
    engineVersion: ENGINE_VERSION,
  };
}

export interface CurrentDividerInput {
  /** Total current entering the parallel group. */
  current: number;
  resistances: readonly number[];
  target: number;
}

/**
 * Current divider rule: in parallel branches, each carries a share of the total current in
 * proportion to its conductance (inversely to its resistance).
 */
export function currentDivider(input: CurrentDividerInput): FundamentalResult {
  const reasons = validResistances(input.resistances);
  if (
    !Number.isInteger(input.target) ||
    input.target < 0 ||
    input.target >= input.resistances.length
  ) {
    reasons.push('The target resistor does not exist.');
  }
  if (!Number.isFinite(input.current)) reasons.push('The current must be a finite number.');
  if (reasons.length > 0) return failedFundamental('current-divider', reasons);

  const { current, resistances, target } = input;
  const conductance = sum(resistances.map((r) => 1 / r));
  const equivalent = 1 / conductance;
  const shares = resistances.map((r) => (current * (1 / r)) / conductance);
  const rk = resistances[target]!;
  const ik = shares[target]!;
  const twoResistors = resistances.length === 2;

  const steps: Step[] = [
    {
      id: 'parallel',
      kind: 'identify',
      title: 'Identify the parallel group',
      text: `${resistances.length} resistors in parallel have the same voltage across them. Their equivalent resistance is R_eq = ${textQuantity(equivalent, 'Ω')}.`,
      latex: [
        `\\frac{1}{R_{eq}} = ${resistances.map((r) => `\\frac{1}{${texQuantity(r, 'Ω')}}`).join(' + ')}`,
        `R_{eq} = ${texQuantity(equivalent, 'Ω')}`,
      ],
    },
    {
      id: 'rule',
      kind: 'solve',
      title: `Current through R${target + 1}`,
      text: twoResistors
        ? `Current divider rule for two resistors: I_k = I × R_other / (R_1 + R_2). Here I_k = ${textQuantity(ik, 'A')}.`
        : `Current divider rule: I_k = I × R_eq / R_k = ${textQuantity(current, 'A')} × ${textQuantity(equivalent, 'Ω')} / ${textQuantity(rk, 'Ω')} = ${textQuantity(ik, 'A')}.`,
      latex: [`I_{${target + 1}} = I \\frac{R_{eq}}{R_{${target + 1}}} = ${texQuantity(ik, 'A')}`],
      answer: { quantity: { value: ik, unit: 'A' }, relTol: 1e-3 },
    },
  ];

  const solved = solveDC(parallelCircuit(current, resistances));
  let error = 1;
  let solverVerified = false;
  if (solved.status === 'ok') {
    solverVerified = solved.verification.verified;
    // Resistor current from its first terminal (the shared node) to ground is positive.
    error = Math.max(
      ...resistances.map((_, k) => relative(shares[k]!, solved.elements[`R${k + 1}`]!.current)),
    );
  }
  const report = makeReport([
    checkRelative(
      'divider.matches-circuit',
      'Every branch current matches a full solution of the circuit',
      error,
      TOLERANCE.identity,
    ),
    checkRelative(
      'divider.shares-add-up',
      'The branch currents add up to the total current',
      relative(sum(shares), current),
      TOLERANCE.identity,
    ),
    checkRelative(
      'solves.verified',
      'The circuit solve used for the check passed its own verification',
      solverVerified ? 0 : 1,
      0,
    ),
  ]);
  steps.push({
    id: 'verification',
    kind: 'check',
    title: 'Verification',
    text: report.verified
      ? 'The branch currents add up to the total, and a full circuit solution agrees.'
      : 'Verification FAILED.',
  });

  return {
    status: 'ok',
    topic: 'current-divider',
    answer: {
      current: { value: ik, unit: 'A' },
      voltage: { value: current * equivalent, unit: 'V' },
      equivalentResistance: { value: equivalent, unit: 'Ω' },
    },
    steps,
    verification: report,
    engineVersion: ENGINE_VERSION,
  };
}

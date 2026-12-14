import { solveAC } from '../analysis/ac.ts';
import { solveDC } from '../analysis/dc.ts';
import type { Diagnostic } from '../diagnostics/diagnostics.ts';
import { createDiagnostic } from '../diagnostics/diagnostics.ts';
import { texQuantity, textQuantity } from '../trace/latex.ts';
import type { Step } from '../trace/types.ts';
import { TOLERANCE, checkRelative, makeReport } from '../verify/report.ts';
import type { VerificationCheck } from '../verify/report.ts';
import { ENGINE_VERSION } from '../version.ts';
import { findTemplate } from './catalog.ts';
import type { Measurement, ProblemRequest, ProblemResult, TemplateValues } from './types.ts';

/** Relative difference, where values below `floor` count as zero: a balanced bridge has a current of 1e-19 A, not a different one. */
function relative(a: number, b: number, floor: number): number {
  const scale = Math.max(Math.abs(a), Math.abs(b));
  return scale <= floor ? 0 : Math.abs(a - b) / scale;
}

/** Rounding noise for a quantity of this unit: 1e-12 of the largest such quantity anywhere in the solved circuit. */
function noiseFloor(unit: string, m: Measurement): number {
  const size = (z: number | { re: number; im: number }): number =>
    typeof z === 'number' ? Math.abs(z) : Math.hypot(z.re, z.im);
  const values: number[] = [];
  if (m.dc !== undefined) {
    if (unit === 'V') values.push(...Object.values(m.dc.nodeVoltages).map(size));
    if (unit === 'A') values.push(...Object.values(m.dc.elements).map((e) => size(e.current)));
    if (unit === 'W') values.push(...Object.values(m.dc.elements).map((e) => size(e.power)));
  }
  if (m.ac !== undefined) {
    if (unit === 'V') values.push(...Object.values(m.ac.nodeVoltages).map(size));
    if (unit === 'A') values.push(...Object.values(m.ac.elements).map((e) => size(e.current)));
    if (unit === 'W' || unit === 'var')
      values.push(...Object.values(m.ac.elements).map((e) => e.power.apparent));
  }
  return 1e-12 * Math.max(0, ...values);
}

function invalid(errors: { field?: string; message: string }[]): ProblemResult {
  return { status: 'invalid', errors, engineVersion: ENGINE_VERSION };
}

function failed(diagnostics: Diagnostic[]): ProblemResult {
  return {
    status: 'failed',
    diagnostics,
    reasons: diagnostics.map((d) => d.message),
    engineVersion: ENGINE_VERSION,
  };
}

/**
 * The Problem Solver pipeline (docs/01-PRD.md FR-P2): check the values, list what is known and what is wanted,
 * check that the circuit can be solved, choose a method and say why, calculate, show the steps, and verify.
 *
 * The answer is the engine's solution of the circuit. It is called verified only if the engine's own checks pass,
 * the method that was run agrees with it, and the textbook formula for the unknown, written without the engine, agrees too.
 */
export function solveProblem(request: ProblemRequest): ProblemResult {
  const template = findTemplate(request.template);
  if (template === undefined) {
    return invalid([
      { field: 'template', message: `There is no template called "${request.template}".` },
    ]);
  }
  const target = template.unknowns.find((u) => u.id === request.unknown);
  if (target === undefined) {
    return invalid([
      {
        field: 'unknown',
        message: `"${request.unknown}" is not something this template can find. Choose one of: ${template.unknowns.map((u) => u.id).join(', ')}.`,
      },
    ]);
  }

  // 1. Validate.
  const errors: { field?: string; message: string }[] = [];
  const values: Record<string, number> = {};
  for (const p of template.params) {
    const value = request.values[p.key];
    if (value === undefined) {
      errors.push({ field: p.key, message: `Enter ${p.label}.` });
    } else if (!Number.isFinite(value)) {
      errors.push({ field: p.key, message: `${p.label} must be a finite number.` });
    } else if (p.rule === 'positive' && !(value > 0)) {
      errors.push({ field: p.key, message: `${p.label} must be above zero.` });
    } else {
      values[p.key] = value;
    }
  }
  for (const key of Object.keys(request.values)) {
    if (!template.params.some((p) => p.key === key)) {
      errors.push({ field: key, message: `"${key}" is not a value of this template.` });
    }
  }
  if (errors.length > 0) return invalid(errors);
  const known: TemplateValues = values;

  // 2. Build the circuit and check it can be solved.
  const circuit = template.build(known);
  const measurement: Measurement = { circuit };
  if (template.domain === 'dc') {
    const dc = solveDC(circuit);
    if (dc.status !== 'ok') return failed(dc.diagnostics);
    measurement.dc = dc;
  } else {
    const ac = solveAC(circuit, { frequencyHz: known['f']! });
    if (ac.status !== 'ok') return failed(ac.diagnostics);
    measurement.ac = ac;
  }

  // 3. Choose the method, run it, and calculate.
  const plan = target.plan(circuit, known);
  const run = plan.run();
  if (run.failed !== undefined) {
    return failed(run.failed.map((message) => createDiagnostic('E_METHOD_MISMATCH', message)));
  }
  const measured = target.measured(measurement, known);
  const expected = target.expected(known);
  const measuredText = textQuantity(measured, target.unit);
  const floor = noiseFloor(target.unit, measurement);

  const knowns = template.params.map((p) => ({
    key: p.key,
    label: p.label,
    quantity: { value: known[p.key]!, unit: p.unit },
  }));
  const steps: Step[] = [
    {
      id: 'known',
      kind: 'identify',
      title: 'What is known',
      text: `${template.name}: ${knowns.map((k) => `${k.label} = ${textQuantity(k.quantity.value, k.quantity.unit)}`).join(', ')}.`,
    },
    { id: 'unknown', kind: 'identify', title: 'What to find', text: `${target.label}.` },
    { id: 'method', kind: 'note', title: `Method: ${plan.label}`, text: plan.reason },
    ...run.steps,
    {
      id: 'answer',
      kind: 'result',
      title: 'Answer',
      text: `${target.label} = ${measuredText}.`,
      latex: [
        `\\text{${target.label.replace(/[^A-Za-z0-9 ]/g, '')}} = ${texQuantity(measured, target.unit)}`,
      ],
      answer: { quantity: { value: measured, unit: target.unit }, relTol: 0.001 },
    },
  ];

  // 4. Verify: the circuit solution's own checks, the method's checks, and two independent agreements.
  const solution = measurement.dc ?? measurement.ac!;
  const checks: VerificationCheck[] = [...solution.verification.checks];
  if (run.verification !== undefined) {
    for (const check of run.verification.checks)
      checks.push({ ...check, id: `method.${check.id}`, label: `${plan.label}: ${check.label}` });
  }
  checks.push(
    checkRelative(
      'closed-form',
      'The textbook formula for this unknown gives the same value',
      relative(measured, expected, floor),
      TOLERANCE.identity,
    ),
  );
  if (run.found !== undefined) {
    checks.push(
      checkRelative(
        'method-agrees',
        `The ${plan.label.toLowerCase()} result agrees with the solution of the whole circuit`,
        relative(run.found, measured, floor),
        TOLERANCE.identity,
      ),
    );
  }
  const report = makeReport(checks);
  steps.push({
    id: 'check',
    kind: 'check',
    title: 'Check',
    text: report.verified
      ? `The whole circuit was solved a second way${run.found !== undefined ? `, the ${plan.label.toLowerCase()} gave ${textQuantity(run.found, target.unit)}` : ''}, and the textbook formula gives ${textQuantity(expected, target.unit)}. All agree.`
      : `The answer did not pass its checks: ${report.checks
          .filter((c) => !c.passed)
          .map((c) => c.label)
          .join('; ')}.`,
  });

  return {
    status: 'ok',
    template: { id: template.id, name: template.name },
    knowns,
    unknown: { id: target.id, label: target.label, unit: target.unit },
    answer: { value: measured, unit: target.unit },
    method: { label: plan.label, reason: plan.reason },
    steps,
    verification: report,
    circuit,
    engineVersion: ENGINE_VERSION,
  };
}

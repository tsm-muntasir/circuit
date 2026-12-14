import { solveDC } from '../analysis/dc.ts';
import { deactivateSources, isIndependentSource, sourceValue } from '../analysis/circuitOps.ts';
import type { DCSolved } from '../analysis/types.ts';
import type { Circuit, ElementId, NodeId } from '../compile/circuit.ts';
import { createDiagnostic } from '../diagnostics/diagnostics.ts';
import { DC_SUPPORTED_TYPES } from '../mna/assemble.ts';
import { COMPONENT_DEFS } from '../model/elements.ts';
import { texQuantity, textQuantity } from '../trace/latex.ts';
import type { Quantity, Step } from '../trace/types.ts';
import { NOISE_FLOOR, TOLERANCE, checkRelative, makeReport } from '../verify/report.ts';
import { ENGINE_VERSION } from '../version.ts';
import type { TheoremRefused, TheoremResult } from './types.ts';

export type SuperpositionTarget =
  { kind: 'node'; node: NodeId } | { kind: 'current'; elementId: ElementId };

function refusedResult(status: TheoremRefused['status'], reasons: string[]): TheoremRefused {
  return {
    status,
    theorem: 'superposition',
    reasons,
    diagnostics: reasons.map((reason) => createDiagnostic('E_THEOREM_NOT_APPLICABLE', reason)),
    engineVersion: ENGINE_VERSION,
  };
}

function targetValue(solution: DCSolved, target: SuperpositionTarget): number {
  return target.kind === 'node'
    ? solution.nodeVoltages[target.node]!
    : solution.elements[target.elementId]!.current;
}

/**
 * Superposition: the response of a linear circuit to several independent sources is the sum
 * of its responses to each source acting alone, with the other independent sources switched
 * off. Dependent sources are never switched off.
 *
 * The answer is verified by comparing the sum with a direct solution for every node voltage
 * and every element current, not just the chosen target.
 */
export function solveSuperposition(
  circuit: Circuit,
  requested?: SuperpositionTarget,
): TheoremResult {
  const reasons: string[] = [];
  for (const element of circuit.elements) {
    if (!DC_SUPPORTED_TYPES.has(element.type)) {
      reasons.push(
        `${element.id} (${COMPONENT_DEFS[element.type].label}) is not linear, and superposition only holds for linear circuits.`,
      );
    }
  }
  const target: SuperpositionTarget | undefined =
    requested ?? (circuit.nodes.length > 1 ? { kind: 'node', node: circuit.nodes[1]! } : undefined);
  if (target === undefined) reasons.push('The circuit has no node to look at.');
  else if (target.kind === 'node' && !circuit.nodes.includes(target.node))
    reasons.push(`Node "${target.node}" does not exist.`);
  else if (target.kind === 'current' && !circuit.elements.some((e) => e.id === target.elementId)) {
    reasons.push(`Element "${target.elementId}" does not exist.`);
  }
  if (reasons.length > 0 || target === undefined) return refusedResult('not_applicable', reasons);

  const full = solveDC(circuit);
  if (full.status === 'failed') {
    return {
      status: 'failed',
      theorem: 'superposition',
      reasons: ['The circuit cannot be solved.'],
      diagnostics: full.diagnostics,
      engineVersion: ENGINE_VERSION,
    };
  }

  const sources = circuit.elements.filter((e) => isIndependentSource(e) && sourceValue(e) !== 0);
  const unit = target.kind === 'node' ? 'V' : 'A';
  const targetName = target.kind === 'node' ? `V(${target.node})` : `I(${target.elementId})`;
  const targetTex = target.kind === 'node' ? `V_{${target.node}}` : `I_{${target.elementId}}`;

  const partials: { sourceId: ElementId; solution: DCSolved }[] = [];
  const steps: Step[] = [
    {
      id: 'target',
      kind: 'identify',
      title: 'Choose what to find',
      text: `Find ${targetName}. The circuit has ${sources.length} independent source${sources.length === 1 ? '' : 's'} with a non-zero value: ${sources.map((s) => s.id).join(', ') || 'none'}.`,
    },
  ];

  for (const source of sources) {
    const alone = deactivateSources(circuit, new Set([source.id]));
    const solution = solveDC(alone);
    if (solution.status === 'failed') {
      return {
        status: 'failed',
        theorem: 'superposition',
        reasons: [`The circuit cannot be solved with only ${source.id} on.`],
        diagnostics: solution.diagnostics,
        engineVersion: ENGINE_VERSION,
      };
    }
    partials.push({ sourceId: source.id, solution });
    const part = targetValue(solution, target);
    steps.push({
      id: `source-${source.id}`,
      kind: 'solve',
      title: `Only ${source.id} acting`,
      text: `Keep ${source.id} on. Replace the other independent voltage sources by short circuits and the other independent current sources by open circuits. Dependent sources stay. Then ${targetName} = ${textQuantity(part, unit)}.`,
      latex: [`${targetTex}^{(${source.id})} = ${texQuantity(part, unit)}`],
      circuit: alone,
      highlight: { elementIds: [source.id] },
      answer: { quantity: { value: part, unit }, relTol: 1e-3 },
    });
  }

  const total = partials.reduce((sum, p) => sum + targetValue(p.solution, target), 0);
  const fullTarget = targetValue(full, target);
  steps.push({
    id: 'sum',
    kind: 'result',
    title: 'Add the contributions',
    text: `${targetName} = ${partials.map((p) => textQuantity(targetValue(p.solution, target), unit)).join(' + ') || '0'} = ${textQuantity(total, unit)}.`,
    latex: [
      `${targetTex} = ${partials.map((p) => texQuantity(targetValue(p.solution, target), unit)).join(' + ') || '0'} = ${texQuantity(total, unit)}`,
    ],
    answer: { quantity: { value: total, unit }, relTol: 1e-3 },
  });

  // Verification: the sum matches the direct solution for every node and every element current.
  let worst = 0;
  const compare = (summed: number, direct: number, scale: number): void => {
    worst = Math.max(worst, scale <= NOISE_FLOOR ? 0 : Math.abs(summed - direct) / scale);
  };
  const voltageScale = Math.max(NOISE_FLOOR, ...Object.values(full.nodeVoltages).map(Math.abs));
  for (const node of circuit.nodes) {
    compare(
      partials.reduce((s, p) => s + p.solution.nodeVoltages[node]!, 0),
      full.nodeVoltages[node]!,
      voltageScale,
    );
  }
  const currentScale = Math.max(
    NOISE_FLOOR,
    ...Object.values(full.elements).map((e) => Math.abs(e.current)),
  );
  for (const element of circuit.elements) {
    compare(
      partials.reduce((s, p) => s + p.solution.elements[element.id]!.current, 0),
      full.elements[element.id]!.current,
      currentScale,
    );
  }
  const report = makeReport([
    checkRelative(
      'superposition.sum',
      'The sum of the contributions equals the direct solution at every node and element',
      worst,
      TOLERANCE.identity,
    ),
    checkRelative(
      'solves.verified',
      'Every network solve used here passed its own verification',
      [full, ...partials.map((p) => p.solution)].every((s) => s.verification.verified) ? 0 : 1,
      0,
    ),
  ]);

  // Power does not superpose, because it is quadratic in the sources.
  if (partials.length > 1) {
    const differing = circuit.elements
      .map((e) => ({
        id: e.id,
        direct: full.elements[e.id]!.power,
        summed: partials.reduce((s, p) => s + p.solution.elements[e.id]!.power, 0),
      }))
      .filter(
        (e) =>
          Math.abs(e.direct - e.summed) >
          1e-9 * Math.max(Math.abs(e.direct), Math.abs(e.summed), NOISE_FLOOR),
      );
    // Use an element that absorbs power as the example, and the one where the gap is largest.
    const example =
      [...differing]
        .filter((e) => e.direct > 0)
        .sort((x, y) => Math.abs(y.direct - y.summed) - Math.abs(x.direct - x.summed))[0] ??
      differing[0];
    steps.push({
      id: 'power',
      kind: 'note',
      title: 'Power does not add up',
      text:
        differing.length === 0
          ? 'In this circuit the power happens to add up, because the sources act on separate parts of it. In general it does not.'
          : `Superposition applies to voltages and currents, not to power. For example ${example!.id} ${example!.direct > 0 ? 'absorbs' : 'delivers'} ${textQuantity(Math.abs(example!.direct), 'W')} in the full circuit, but adding the powers from each source alone gives ${textQuantity(Math.abs(example!.summed), 'W')}. Always add currents or voltages first, then compute power.`,
    });
  }
  steps.push({
    id: 'verification',
    kind: 'check',
    title: 'Verification',
    text: report.verified
      ? `The sum agrees with a direct solution of the whole circuit (${targetName} = ${textQuantity(fullTarget, unit)}) at every node and element.`
      : `Verification FAILED: ${report.checks
          .filter((c) => !c.passed)
          .map((c) => c.label)
          .join('; ')}.`,
  });

  const answer: Record<string, Quantity> = { total: { value: total, unit } };
  for (const p of partials)
    answer[`contribution.${p.sourceId}`] = { value: targetValue(p.solution, target), unit };

  return {
    status: 'ok',
    theorem: 'superposition',
    theory: {
      summary:
        'Superposition: in a linear circuit with several independent sources, any voltage or current equals the sum of the values caused by each independent source acting alone. The other independent sources are switched off (voltage sources short, current sources open). Dependent sources stay in the circuit.',
      formulasLatex: ['x = x^{(1)} + x^{(2)} + \\dots + x^{(n)}'],
    },
    interpretation: `${targetName} is found as the sum of ${partials.length} contribution${partials.length === 1 ? '' : 's'}.`,
    steps,
    answer,
    verification: report,
    diagnostics: [],
    engineVersion: ENGINE_VERSION,
  };
}

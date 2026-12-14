import { markAnswer } from '../marking/marking.ts';
import type { Marking } from '../marking/marking.ts';
import { textQuantity } from '../trace/latex.ts';
import type { Quantity } from '../trace/types.ts';
import { TEMPLATES, findTemplate } from './catalog.ts';
import { solveProblem } from './solveProblem.ts';
import type { ProblemSolved, TemplateParam } from './types.ts';

/**
 * Practice problems: a template, an unknown and a seed. The same seed always gives the same values, so a problem
 * can be named by three small things and the answer is never stored: it is found by solving the circuit
 * (docs/01-PRD.md FR-L5).
 */

export interface PracticeRef {
  template: string;
  unknown: string;
  seed: number;
}

export interface PracticeProblem extends PracticeRef {
  values: Record<string, number>;
  statement: string;
  find: { label: string; unit: string };
  knowns: { label: string; quantity: Quantity }[];
  diagram: string;
}

/** A small, repeatable random number generator (mulberry32). */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const E12 = [1, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2];

function choose<T>(next: () => number, items: readonly T[]): T {
  return items[Math.floor(next() * items.length)]!;
}

/** A value of the kind a textbook uses: preferred resistor values, round voltages, common frequencies. */
function typicalValue(param: TemplateParam, next: () => number): number {
  switch (param.unit) {
    case 'V':
      return choose(next, [5, 6, 9, 10, 12, 15, 20, 24, 48]);
    case 'Ω':
      return choose(next, E12) * choose(next, [10, 100, 1000]);
    case 'Hz':
      return choose(next, [50, 60, 400, 1000, 5000]);
    case 'H':
      return choose(next, [1, 2.2, 4.7, 10, 22, 47, 100]) * 1e-3;
    case 'F':
      return choose(next, [0.1, 0.22, 0.47, 1, 2.2, 4.7, 10]) * 1e-6;
    default:
      return param.defaultValue;
  }
}

/**
 * The problem for a template, an unknown and a seed. An answer that would be zero (a balanced bridge) is skipped,
 * because a student cannot be marked on "0" in a way that tests anything.
 */
export function generateProblem(ref: PracticeRef): PracticeProblem | undefined {
  const template = findTemplate(ref.template);
  const unknown = template?.unknowns.find((u) => u.id === ref.unknown);
  if (template === undefined || unknown === undefined) return undefined;

  let seed = ref.seed >>> 0;
  for (let attempt = 0; attempt < 50; attempt += 1, seed = (seed + 1) >>> 0) {
    const next = seededRandom(seed);
    const values: Record<string, number> = {};
    for (const param of template.params) values[param.key] = typicalValue(param, next);
    const expected = unknown.expected(values);
    if (!Number.isFinite(expected) || Math.abs(expected) < 1e-9) continue;
    const knowns = template.params.map((p) => ({
      label: p.label,
      quantity: { value: values[p.key]!, unit: p.unit },
    }));
    return {
      template: template.id,
      unknown: unknown.id,
      seed,
      values,
      statement: `${template.summary} The values are: ${knowns.map((k) => `${k.label} = ${textQuantity(k.quantity.value, k.quantity.unit)}`).join(', ')}.`,
      find: { label: unknown.label, unit: unknown.unit },
      knowns,
      diagram: template.diagram,
    };
  }
  return undefined;
}

export interface PracticeMarking {
  marking: Marking;
  /** The worked solution. It is included only when asked for, after an attempt. */
  solution?: ProblemSolved;
}

/**
 * Marks a typed answer by solving the problem's circuit and comparing. The expected value comes from the
 * verified solution, never from a stored answer. A solution that is not verified is not used to mark.
 */
export function markPractice(
  ref: PracticeRef,
  text: string,
  options: { reveal?: boolean; relTol?: number } = {},
): PracticeMarking | undefined {
  const problem = generateProblem(ref);
  if (problem === undefined) return undefined;
  const result = solveProblem({
    template: problem.template,
    unknown: problem.unknown,
    values: problem.values,
  });
  if (result.status !== 'ok' || !result.verification.verified) return undefined;
  const marking = markAnswer({
    text,
    expected: result.answer,
    ...(options.relTol !== undefined && { relTol: options.relTol }),
  });
  return { marking, ...(options.reveal === true && { solution: result }) };
}

/** Every template and unknown that can be practised, in the order the catalog lists them. */
export function practiceTopics(): {
  template: string;
  templateName: string;
  unknown: string;
  label: string;
}[] {
  return TEMPLATES.flatMap((template) =>
    template.unknowns.map((unknown) => ({
      template: template.id,
      templateName: template.name,
      unknown: unknown.id,
      label: unknown.label,
    })),
  );
}

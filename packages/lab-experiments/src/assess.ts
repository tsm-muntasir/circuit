import type { BenchDocument } from '@eee/lab-core';
import { contextOf } from './checks.ts';
import type { ComparisonFinding } from './compare.ts';
import { evaluateProgress } from './progress.ts';
import type { Experiment } from './types.ts';

/**
 * The marks of an experiment handed in (docs/virtual-lab/05 section 7), worked out from the bench and nothing else, so
 * the same bench always has the same marks and a person can see where each came from. A hundred marks:
 *
 *   70  the readings: an equal share for each task, whole when the reading is inside its tolerance of what the reference
 *       says and nothing when it is outside or was not taken
 *   15  the circuit: whole when it joins up as the reference says, 5 less for each connection that is missing or wrong
 *   10  practice: 2 less for each mistake the bench showed in assessment mode (a short circuit, a part overloaded, a fuse blown)
 *    5  the answers: an equal share for each question that has an answer. They are not marked right or wrong here.
 */

export const MARKS = { readings: 70, circuit: 15, practice: 10, answers: 5 } as const;
export const CIRCUIT_PENALTY = 5;
export const MISTAKE_PENALTY = 2;

export interface ReadingMark {
  task: string;
  label: string;
  status: 'correct' | 'outside' | 'missing';
  points: number;
  of: number;
}

export interface Assessment {
  score: number;
  max: number;
  readings: ReadingMark[];
  circuit: { points: number; of: number; issues: ComparisonFinding[] };
  practice: { points: number; of: number; mistakes: string[] };
  answers: { points: number; of: number; answered: number; total: number };
}

const round = (x: number): number => Math.round(x * 10) / 10;

/** The code of a noted mistake: `SHORT_CIRCUIT:instrument-i1` is a `SHORT_CIRCUIT`. */
export const mistakeCode = (key: string): string => key.split(':')[0] ?? key;

export function assess(experiment: Experiment, doc: BenchDocument): Assessment {
  const progress = evaluateProgress(experiment, contextOf(doc));
  const each = MARKS.readings / Math.max(1, progress.tasks.length);
  const readings = progress.tasks.map((t): ReadingMark => {
    const status =
      t.record === undefined ? 'missing' : t.outcome?.within === true ? 'correct' : 'outside';
    return {
      task: t.task.id,
      label: t.task.label,
      status,
      points: status === 'correct' ? each : 0,
      of: each,
    };
  });
  const issues = progress.findings;
  const circuit = Math.max(0, MARKS.circuit - CIRCUIT_PENALTY * issues.length);
  const mistakes = Object.keys(doc.experiment?.mistakes ?? {});
  const practice = Math.max(0, MARKS.practice - MISTAKE_PENALTY * mistakes.length);
  const total = experiment.questions.length;
  const answered = experiment.questions.filter(
    (q) => (doc.experiment?.answers[q.id] ?? '').trim() !== '',
  ).length;
  const answerPoints = total === 0 ? MARKS.answers : (MARKS.answers * answered) / total;
  const score = round(
    readings.reduce((sum, r) => sum + r.points, 0) + circuit + practice + answerPoints,
  );
  return {
    score,
    max: 100,
    readings: readings.map((r) => ({ ...r, points: round(r.points), of: round(r.of) })),
    circuit: { points: circuit, of: MARKS.circuit, issues },
    practice: { points: practice, of: MARKS.practice, mistakes },
    answers: { points: round(answerPoints), of: MARKS.answers, answered, total },
  };
}

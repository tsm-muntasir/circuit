import { dmmPanel } from '@eee/lab-core';
import type { DmmDisplay, Observation } from '@eee/lab-core';
import type { DCSolved } from '@eee/circuit-engine';
import { check, joined } from './checks.ts';
import type { Context } from './checks.ts';
import { compareWithReference } from './compare.ts';
import type { ComparisonFinding } from './compare.ts';
import { evaluate, parse } from './expr.ts';
import { referenceFns, solveReference } from './reference.ts';
import type { Experiment, Step, Task, Tolerance } from './types.ts';

/**
 * How far a student has got in an experiment, worked out from the bench alone: which steps are done, which readings can
 * be taken and which have been, and how each compares with what the reference says it should be.
 */

export type ReadFailure =
  /** The instrument the task names is not on the bench. */
  | 'no-instrument'
  /** The selector is on another function. */
  | 'wrong-mode'
  /** The probes are not where the task asks for them. */
  | 'wrong-place'
  /** Something the task needs set first is not set. */
  | 'not-ready'
  /** The display shows no number: OL, ----, or the meter is off. */
  | 'no-reading';

export type Read =
  { ok: true; observation: Observation } | { ok: false; reason: ReadFailure; detail?: string };

const MODES: Record<Task['measure']['kind'], readonly string[]> = {
  voltage: ['vdc'],
  current: ['madc', 'adc'],
  resistance: ['ohm'],
};

const referenceSolutions = new WeakMap<Experiment, Map<string, DCSolved>>();

function solvedFor(experiment: Experiment, task: Task): DCSolved {
  const key = JSON.stringify(task.with ?? {});
  let byKey = referenceSolutions.get(experiment);
  if (byKey === undefined) {
    byKey = new Map();
    referenceSolutions.set(experiment, byKey);
  }
  let solved = byKey.get(key);
  if (solved === undefined) {
    solved = solveReference(experiment, task.with ?? {});
    byKey.set(key, solved);
  }
  return solved;
}

/** What the reference says the task's reading should be. */
export function expectedValue(experiment: Experiment, task: Task): number {
  const solved = solvedFor(experiment, task);
  return evaluate(parse(task.expected), { vars: {}, fns: referenceFns(experiment, solved) });
}

/** Whether a task can be read now, and if it can, what the reading is. */
export function readTask(task: Task, ctx: Context): Read {
  const meter = ctx.doc.instruments.find((i) => i.ref === task.instrument);
  if (meter === undefined || meter.type !== 'dmm') return { ok: false, reason: 'no-instrument' };
  const panel = dmmPanel(meter);
  if (!MODES[task.measure.kind].includes(panel.mode)) return { ok: false, reason: 'wrong-mode' };

  const ref = meter.ref;
  const at = (jack: string, where: string): boolean => joined(ctx, `${ref}.${jack}`, where);
  const m = task.measure;
  let placed: boolean;
  if (m.kind === 'voltage') {
    placed =
      (at('VOHM', m.plus) && at('COM', m.minus)) || (at('VOHM', m.minus) && at('COM', m.plus));
  } else if (m.kind === 'resistance') {
    placed = (at('VOHM', m.a) && at('COM', m.b)) || (at('VOHM', m.b) && at('COM', m.a));
  } else {
    const jack = panel.mode === 'madc' ? 'MA' : '10A';
    placed = (at(jack, m.from) && at('COM', m.to)) || (at(jack, m.to) && at('COM', m.from));
  }
  if (!placed) return { ok: false, reason: 'wrong-place' };

  if (!(task.requires ?? []).every((c) => check(ctx, c)))
    return {
      ok: false,
      reason: 'not-ready',
      ...(task.setup !== undefined && { detail: task.setup }),
    };

  const display = ctx.solution().displays[meter.id] as DmmDisplay | undefined;
  if (display === undefined || display.state !== 'ok' || display.shown === undefined)
    return { ok: false, reason: 'no-reading' };
  return {
    ok: true,
    observation: {
      task: task.id,
      value: display.shown,
      text: `${display.text} ${display.unit}`,
      unit: task.unit,
      instrument: ref,
    },
  };
}

export interface Outcome {
  /** (measured - expected) / expected, as a fraction. Signs are not compared, only sizes. */
  error: number;
  within: boolean;
}

/** A reading against what it should be. The size is compared, not the sign: the probes can be either way round. */
export function compareReading(tolerance: Tolerance, measured: number, expected: number): Outcome {
  const difference = Math.abs(measured) - Math.abs(expected);
  const allowed = Math.max(tolerance.absolute ?? 0, (tolerance.relative ?? 0) * Math.abs(expected));
  return {
    error: expected === 0 ? (difference === 0 ? 0 : Infinity) : difference / Math.abs(expected),
    within: Math.abs(difference) <= allowed * (1 + 1e-9) + 1e-15,
  };
}

export interface TaskProgress {
  task: Task;
  record: Observation | undefined;
  /** What reading it would give now. */
  read: Read;
  expected: number;
  outcome: Outcome | undefined;
}

export interface Progress {
  steps: { step: Step; done: boolean }[];
  /** The first step that is not done, or undefined when all are. */
  current: Step | undefined;
  tasks: TaskProgress[];
  findings: ComparisonFinding[];
  /** Every step is done and every task is recorded. */
  complete: boolean;
}

export function evaluateProgress(experiment: Experiment, ctx: Context): Progress {
  const steps = experiment.steps.map((step) => ({ step, done: check(ctx, step.done) }));
  const tasks = experiment.tasks.map((task): TaskProgress => {
    const record = ctx.doc.experiment?.records.find((r) => r.task === task.id);
    const expected = expectedValue(experiment, task);
    return {
      task,
      record,
      read: readTask(task, ctx),
      expected,
      outcome:
        record === undefined ? undefined : compareReading(task.tolerance, record.value, expected),
    };
  });
  return {
    steps,
    current: steps.find((s) => !s.done)?.step,
    tasks,
    findings: compareWithReference(experiment, ctx),
    complete: steps.every((s) => s.done) && tasks.every((t) => t.record !== undefined),
  };
}

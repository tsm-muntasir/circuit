import { dmmPanel, objectDef } from '@eee/lab-core';
import type {
  AnalyzerDisplay,
  BenchDocument,
  DmmDisplay,
  Observation,
  ScopeDisplay,
} from '@eee/lab-core';
import { formatValue } from '@eee/circuit-engine';
import type { DCSolved } from '@eee/circuit-engine';
import { acFns } from './acFns.ts';
import { analogFns } from './analogFns.ts';
import { digitalFns } from './digitalFns.ts';
import { check, joined, scopeQuantity } from './checks.ts';
import type { Context } from './checks.ts';
import { compareWithReference } from './compare.ts';
import type { ComparisonFinding } from './compare.ts';
import { MissingValue, evaluate, parse } from './expr.ts';
import type { Fn } from './expr.ts';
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
  acVoltage: ['vac'],
  waveform: [],
  transfer: [],
  word: [],
  timing: [],
};

/** The readings that are of a waveform or of AC volts: expected from the closed forms of the experiment, and not from the solved reference. */
const FORMULA_KINDS: ReadonlySet<Task['measure']['kind']> = new Set([
  'acVoltage',
  'waveform',
  'transfer',
  'word',
  'timing',
]);

const FORMULA_FNS = {
  ...acFns,
  ...analogFns,
  ...digitalFns,
  abs: (x: number | string) => Math.abs(Number(x)),
  sqrt: (x: number | string) => Math.sqrt(Number(x)),
  min: (a: number | string, b: number | string) => Math.min(Number(a), Number(b)),
  max: (a: number | string, b: number | string) => Math.max(Number(a), Number(b)),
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

/**
 * The value of a setting of a part or an instrument, for an expected value that follows what the student has set: the bench's if
 * there is one, otherwise what the experiment starts it with, otherwise the default of the part. A word (a diode's model) comes
 * back as a word.
 */
export function settingOf(
  experiment: Experiment,
  doc: BenchDocument | undefined,
  ref: string,
  key: string,
): number | string {
  const part = doc?.parts.find((p) => p.ref === ref);
  const instrument = doc?.instruments.find((i) => i.ref === ref);
  const here =
    part?.params[key] ?? (instrument?.panel as Record<string, unknown> | undefined)?.[key];
  if (typeof here === 'number' || typeof here === 'string') return here;
  const step = experiment.start.find(
    (s) => (s.do === 'part' || s.do === 'instrument') && s.ref === ref,
  );
  if (step !== undefined && (step.do === 'part' || step.do === 'instrument')) {
    const set = step.set?.[key];
    if (typeof set === 'number' || typeof set === 'string') return set;
    const def = objectDef(step.type)?.params.find((p) => p.key === key)?.default;
    if (typeof def === 'number' || typeof def === 'string') return def;
  }
  throw new MissingValue(`${ref} has no ${key}.`);
}

/** The functions an expected value that is a closed form may call, with `part('R1', 'resistance')` reading the bench as it is. */
export function formulaFns(experiment: Experiment, doc?: BenchDocument): Record<string, Fn> {
  return {
    ...FORMULA_FNS,
    part: (ref, key) => settingOf(experiment, doc, String(ref), String(key)),
  };
}

/** What the reference says the task's reading should be. With `doc`, a closed form reads the values of the parts as they are set on the bench. */
export function expectedValue(experiment: Experiment, task: Task, doc?: BenchDocument): number {
  // An experiment whose diagram only gives connections (reference 'topology') has no DC solution to read from: all its expected values are closed forms.
  if (FORMULA_KINDS.has(task.measure.kind) || experiment.reference === 'topology')
    return evaluate(parse(task.expected), { vars: {}, fns: formulaFns(experiment, doc) });
  const solved = solvedFor(experiment, task);
  return evaluate(parse(task.expected), { vars: {}, fns: referenceFns(experiment, solved) });
}

/** What a task of a waveform reads from the scope: the instrument, and the number the display gives. */
function readWaveform(task: Task, ctx: Context): Read {
  const scope = ctx.doc.instruments.find((i) => i.ref === task.instrument);
  if (scope === undefined || scope.type !== 'scope') return { ok: false, reason: 'no-instrument' };
  const m = task.measure;
  if (m.kind !== 'waveform' && m.kind !== 'transfer') return { ok: false, reason: 'wrong-place' };
  const ref = scope.ref;
  const at = (jack: string, where: string): boolean => joined(ctx, `${ref}.${jack}`, where);
  const probes: { jack: string; clip: string; where: string }[] =
    m.kind === 'waveform'
      ? [
          {
            jack: m.channel === 'ch1' ? 'CH1' : 'CH2',
            clip: m.channel === 'ch1' ? 'CH1G' : 'CH2G',
            where: m.at,
          },
        ]
      : [
          { jack: 'CH1', clip: 'CH1G', where: m.input },
          { jack: 'CH2', clip: 'CH2G', where: m.output },
        ];
  const ground = m.ground;
  if (!probes.every((p) => at(p.jack, p.where) && at(p.clip, ground)))
    return { ok: false, reason: 'wrong-place' };
  if (!(task.requires ?? []).every((c) => check(ctx, c)))
    return {
      ok: false,
      reason: 'not-ready',
      ...(task.setup !== undefined && { detail: task.setup }),
    };
  const display = ctx.solution().displays[scope.id] as ScopeDisplay | undefined;
  if (display === undefined || display.state !== 'ok') return { ok: false, reason: 'no-reading' };
  const channels = m.kind === 'waveform' ? [m.channel] : (['ch1', 'ch2'] as const);
  for (const channel of channels) {
    const shown = display.channels[channel === 'ch1' ? 0 : 1];
    if (!shown.on || !shown.connected)
      return {
        ok: false,
        reason: 'not-ready',
        detail: `Channel ${channel === 'ch1' ? 1 : 2} of ${ref} is off or has nothing on its probe.`,
      };
  }
  let value: number | undefined;
  if (m.kind === 'waveform') value = scopeQuantity(display, m.quantity, m.channel);
  else if (m.quantity === 'phase') value = display.phase;
  else {
    const input = display.channels[0].measurements?.vpp;
    const output = display.channels[1].measurements?.vpp;
    value = input === undefined || output === undefined || input <= 0 ? undefined : output / input;
  }
  if (value === undefined || !Number.isFinite(value))
    return {
      ok: false,
      reason: 'no-reading',
      detail: `${ref} has nothing to measure here: it needs at least two whole periods of the signal on the screen.`,
    };
  return {
    ok: true,
    observation: {
      task: task.id,
      value,
      text: formatValue(value, task.unit, { digits: 4 }),
      unit: task.unit,
      instrument: ref,
    },
  };
}

/** What a task of a logic analyzer reads: the word of the levels of its inputs, or the timing of one input (or of two). */
function readLogic(task: Task, ctx: Context): Read {
  const analyzer = ctx.doc.instruments.find((i) => i.ref === task.instrument);
  if (analyzer === undefined || analyzer.type !== 'la')
    return { ok: false, reason: 'no-instrument' };
  const m = task.measure;
  if (m.kind !== 'word' && m.kind !== 'timing') return { ok: false, reason: 'wrong-place' };
  const ref = analyzer.ref;
  const at = (jack: string, where: string): boolean => joined(ctx, `${ref}.${jack}`, where);
  const probes =
    m.kind === 'word'
      ? m.channels
      : [{ channel: m.channel, at: m.at }, ...(m.from === undefined ? [] : [m.from])];
  if (!probes.every((p) => at(`CH${p.channel}`, p.at)) || !at('GND', m.ground))
    return { ok: false, reason: 'wrong-place' };
  if (!(task.requires ?? []).every((c) => check(ctx, c)))
    return {
      ok: false,
      reason: 'not-ready',
      ...(task.setup !== undefined && { detail: task.setup }),
    };
  const display = ctx.solution().displays[analyzer.id] as AnalyzerDisplay | undefined;
  if (display === undefined || display.state !== 'ok') return { ok: false, reason: 'no-reading' };
  let value: number | undefined;
  if (m.kind === 'word') {
    value = 0;
    for (const p of m.channels) {
      const level = display.channels[p.channel]?.level;
      if (level !== 'H' && level !== 'L') {
        value = undefined;
        break;
      }
      if (level === 'H') value += 2 ** p.channel;
    }
  } else {
    if (display.mode !== 'timing')
      return {
        ok: false,
        reason: 'not-ready',
        detail: `${ref} has to be in timing mode.`,
      };
    const c = display.channels[m.channel];
    if (m.quantity === 'frequency') value = c?.frequency;
    else if (m.quantity === 'period') value = c?.period;
    else if (m.quantity === 'duty') value = c?.duty;
    else {
      const source = m.from === undefined ? undefined : display.channels[m.from.channel];
      // The edge of the source it starts from, and the edge of this input it ends at.
      const [start, end] = {
        riseDelay: ['rise', 'rise'],
        fallDelay: ['fall', 'fall'],
        fallRiseDelay: ['fall', 'rise'],
        riseFallDelay: ['rise', 'fall'],
      }[m.quantity] as ['rise' | 'fall', 'rise' | 'fall'];
      const a = start === 'rise' ? source?.riseTimes : source?.fallTimes;
      const b = end === 'rise' ? c?.riseTimes : c?.fallTimes;
      const from = a?.[0];
      const to = from === undefined ? undefined : b?.find((t) => t >= from);
      value = from === undefined || to === undefined ? undefined : to - from;
    }
  }
  if (value === undefined || !Number.isFinite(value))
    return {
      ok: false,
      reason: 'no-reading',
      detail: `${ref} has nothing to read here: the inputs are not at levels, or the time base shows too few edges.`,
    };
  return {
    ok: true,
    observation: {
      task: task.id,
      value,
      text: formatValue(value, task.unit, { digits: 4 }),
      unit: task.unit,
      instrument: ref,
    },
  };
}

/** Whether a task can be read now, and if it can, what the reading is. */
export function readTask(task: Task, ctx: Context): Read {
  if (task.measure.kind === 'word' || task.measure.kind === 'timing') return readLogic(task, ctx);
  if (task.measure.kind === 'waveform' || task.measure.kind === 'transfer')
    return readWaveform(task, ctx);
  const meter = ctx.doc.instruments.find((i) => i.ref === task.instrument);
  if (meter === undefined || meter.type !== 'dmm') return { ok: false, reason: 'no-instrument' };
  const panel = dmmPanel(meter);
  if (!MODES[task.measure.kind].includes(panel.mode)) return { ok: false, reason: 'wrong-mode' };

  const ref = meter.ref;
  const at = (jack: string, where: string): boolean => joined(ctx, `${ref}.${jack}`, where);
  const m = task.measure;
  let placed: boolean;
  if (m.kind === 'voltage' || m.kind === 'acVoltage') {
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
export function compareReading(
  tolerance: Tolerance,
  measured: number,
  expected: number,
  signed = false,
  angle = false,
): Outcome {
  let difference = signed ? measured - expected : Math.abs(measured) - Math.abs(expected);
  // Angles go round: 179° and −179° are 2° apart, not 358°.
  if (angle && signed) difference = ((((difference + 180) % 360) + 360) % 360) - 180;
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
    // A reading is held to what was expected when it was taken: the values of the parts may have been changed since.
    const expected = record?.expected ?? expectedValue(experiment, task, ctx.doc);
    const read = readTask(task, ctx);
    return {
      task,
      record,
      read: read.ok ? { ok: true, observation: { ...read.observation, expected } } : read,
      expected,
      outcome:
        record === undefined
          ? undefined
          : compareReading(
              task.tolerance,
              record.value,
              expected,
              task.signed === true,
              task.unit === '°',
            ),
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

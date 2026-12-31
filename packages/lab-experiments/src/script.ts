import { applyEdit, createBench, parseSeatLabel, simulate, withLogic } from '@eee/lab-core';
import type { BenchDocument, Edit, Seat } from '@eee/lab-core';
import { contextOf } from './checks.ts';
import { expectedValue, readTask } from './progress.ts';
import type { Experiment, SolutionStep } from './types.ts';

/**
 * A scripted solution is a list of steps that a person would take, in the vocabulary of the bench. It starts an
 * experiment (the instruments and the parts that are on the table) and, in the contract test, finishes it. The
 * interface does the same steps with its controls, and the browser tests drive it from the same data.
 */

class ScriptError extends Error {}

function run(doc: BenchDocument, edit: Edit): BenchDocument {
  const result = applyEdit(doc, edit);
  if (result.error !== undefined) throw new ScriptError(`${edit.type}: ${result.error}`);
  return result.doc;
}

function holeOf(doc: BenchDocument, label: string): Extract<Seat, { kind: 'hole' }> {
  const seat = parseSeatLabel(doc, label);
  if (seat === undefined || seat.kind !== 'hole') throw new ScriptError(`${label} is not a hole`);
  return seat;
}

function targetOf(doc: BenchDocument, ref: string) {
  const part = doc.parts.find((p) => p.ref === ref);
  if (part !== undefined) return { kind: 'part' as const, id: part.id };
  const instrument = doc.instruments.find((i) => i.ref === ref);
  if (instrument !== undefined) return { kind: 'instrument' as const, id: instrument.id };
  throw new ScriptError(`there is no ${ref} on the bench`);
}

const sameSeat = (a: Seat, b: Seat): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * A step, and then what the memories of the bench hold after it. The page writes them into the bench as each solution
 * arrives, so a flip-flop has counted the edge that a step made by the time the next step is taken. A bench with no logic
 * on it is not solved here. This solves, so it is for the tests and for a bench that is not on a page: the page starts an
 * experiment with `startBench`, which does not.
 */
export function applyStep(
  experiment: Experiment,
  doc: BenchDocument,
  step: SolutionStep,
): BenchDocument {
  const next = applyRaw(experiment, doc, step);
  if (!next.parts.some((p) => p.type === 'ic-dip14' || p.type === 'ic-dip16')) return next;
  let settled = next;
  for (let i = 0; i < 4; i += 1) {
    const written = withLogic(settled, simulate(settled).logic);
    if (written === settled) break;
    settled = written;
  }
  return settled;
}

function applyRaw(experiment: Experiment, doc: BenchDocument, step: SolutionStep): BenchDocument {
  try {
    switch (step.do) {
      case 'part': {
        const at = { x: step.x ?? -480 + 45 * doc.parts.length, y: step.y ?? 150 };
        let next = run(doc, { type: 'add', objectType: step.type, ...at });
        const made = next.parts.at(-1)!;
        if (made.ref !== step.ref)
          next = run(next, {
            type: 'setRef',
            target: { kind: 'part', id: made.id },
            ref: step.ref,
          });
        for (const [key, value] of Object.entries(step.set ?? {}))
          next = run(next, { type: 'setParam', target: { kind: 'part', id: made.id }, key, value });
        if (step.at !== undefined) {
          const hole = holeOf(next, step.at);
          next = run(next, {
            type: 'seatPart',
            partId: made.id,
            boardId: hole.boardId,
            hole: hole.hole,
          });
        }
        return next;
      }
      case 'seat': {
        const part = doc.parts.find((p) => p.ref === step.ref);
        if (part === undefined) throw new ScriptError(`there is no ${step.ref}`);
        const hole = holeOf(doc, step.at);
        return run(doc, {
          type: 'seatPart',
          partId: part.id,
          boardId: hole.boardId,
          hole: hole.hole,
        });
      }
      case 'instrument': {
        const sameType = doc.instruments.filter((i) => i.type === step.type).length;
        const fixed: Partial<Record<typeof step.type, number>> = {
          psu: -400,
          mains: -450,
          fgen: 380,
          scope: 120,
        };
        const at = {
          x: step.x ?? fixed[step.type] ?? -150 + 200 * sameType,
          y: step.y ?? -250,
        };
        let next = run(doc, { type: 'add', objectType: step.type, ...at });
        const made = next.instruments.at(-1)!;
        if (made.ref !== step.ref)
          next = run(next, {
            type: 'setRef',
            target: { kind: 'instrument', id: made.id },
            ref: step.ref,
          });
        for (const [key, value] of Object.entries(step.set ?? {}))
          next = run(next, {
            type: 'setParam',
            target: { kind: 'instrument', id: made.id },
            key,
            value,
          });
        return next;
      }
      case 'set':
        return run(doc, {
          type: 'setParam',
          target: targetOf(doc, step.ref),
          key: step.key,
          value: step.value,
        });
      case 'setting':
        return run(doc, { type: 'setSetting', key: step.key, value: step.value });
      case 'lead': {
        const a = parseSeatLabel(doc, step.from);
        const b = parseSeatLabel(doc, step.to);
        if (a === undefined || b === undefined)
          throw new ScriptError(`${step.from} or ${step.to} is not a place`);
        return run(doc, {
          type: 'addWire',
          a,
          b,
          colour: (step.colour ?? (/NEG|COM|-/.test(step.from) ? 'black' : 'red')) as never,
        });
      }
      case 'unlead': {
        const a = parseSeatLabel(doc, step.from);
        const b = parseSeatLabel(doc, step.to);
        const wire = doc.wires.find(
          (w) =>
            a !== undefined &&
            b !== undefined &&
            ((sameSeat(w.a, a) && sameSeat(w.b, b)) || (sameSeat(w.a, b) && sameSeat(w.b, a))),
        );
        if (wire === undefined)
          throw new ScriptError(`there is no lead from ${step.from} to ${step.to}`);
        return run(doc, { type: 'delete', targets: [{ kind: 'wire', id: wire.id }] });
      }
      case 'record': {
        const task = experiment.tasks.find((t) => t.id === step.task);
        if (task === undefined) throw new ScriptError(`there is no task ${step.task}`);
        const read = readTask(task, contextOf(doc));
        if (!read.ok) throw new ScriptError(`${step.task} cannot be read: ${read.reason}`);
        // The expected value is kept with the reading, as the page keeps it: what was asked of the bench when it was read.
        const expected = expectedValue(experiment, task, doc);
        return run(doc, { type: 'record', observation: { ...read.observation, expected } });
      }
    }
  } catch (error) {
    if (error instanceof ScriptError)
      throw new ScriptError(`${experiment.slug}, step ${JSON.stringify(step)}: ${error.message}`);
    throw error;
  }
}

export function applySteps(
  experiment: Experiment,
  doc: BenchDocument,
  steps: readonly SolutionStep[],
): BenchDocument {
  return steps.reduce((next, step) => applyStep(experiment, next, step), doc);
}

/** A new bench for the experiment: the table as the experiment gives it, and nothing the student has to do yet. */
export function startBench(
  experiment: Experiment,
  id: string,
  now: string,
  seed = 1,
): BenchDocument {
  let doc = createBench(id, experiment.title, now, seed);
  doc = run(doc, { type: 'setExperiment', slug: experiment.slug });
  // The table is only set out: nothing is seated or switched on, so there is nothing to solve, and the page's main thread
  // does not solve.
  return experiment.start.reduce((next, step) => applyRaw(experiment, next, step), doc);
}

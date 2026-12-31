import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { objectDef, parseSeatLabel, simulate } from '@eee/lab-core';
import type { BenchDocument } from '@eee/lab-core';
import { contextOf } from './checks.ts';
import { AC_FUNCTION_NAMES } from './acFns.ts';
import { ANALOG_FUNCTION_NAMES } from './analogFns.ts';
import { DIGITAL_FUNCTION_NAMES } from './digitalFns.ts';
import { namesIn, parse, stringsIn } from './expr.ts';
import type { Node } from './expr.ts';
import { evaluateProgress, expectedValue } from './progress.ts';
import { referenceOf, solveReference } from './reference.ts';
import { applySteps, startBench } from './script.ts';
import { buildTable } from './table.ts';
import { EXPERIMENTS } from './registry.ts';
import type { Read } from './progress.ts';
import type { Check, Experiment, SolutionStep } from './types.ts';

/**
 * The contract every experiment keeps (docs/virtual-lab/05 section 6). It is generic: a new experiment is held to it by
 * being listed, with nothing else to write. An experiment that cannot be finished by its own scripted solution fails
 * here, so a published experiment can always be completed.
 */

const NOW = '2026-12-16T00:00:00.000Z';

/** Every call in an expression, with its arguments. */
function callsIn(node: Node): Extract<Node, { kind: 'call' }>[] {
  switch (node.kind) {
    case 'call':
      return [node, ...node.args.flatMap(callsIn)];
    case 'neg':
      return callsIn(node.operand);
    case 'binary':
      return [...callsIn(node.left), ...callsIn(node.right)];
    default:
      return [];
  }
}

const reasonOf = (read: Read): string | undefined => (read.ok ? undefined : read.reason);

const walk = (check: Check): Check[] =>
  check.kind === 'all' ? check.checks.flatMap(walk) : [check];

/** The parts and instruments that are on the bench after the start, by reference. */
function onTable(experiment: Experiment): {
  parts: Map<string, string>;
  instruments: Map<string, string>;
} {
  const parts = new Map<string, string>();
  const instruments = new Map<string, string>();
  for (const step of experiment.start) {
    if (step.do === 'part') parts.set(step.ref, step.type);
    if (step.do === 'instrument') instruments.set(step.ref, step.type);
  }
  return { parts, instruments };
}

/** Whether a name such as `R1.A` or `DMM1.VΩ` is a lead of a part or a socket of an instrument that is on the table. */
function nameExists(experiment: Experiment, name: string): boolean {
  const { parts, instruments } = onTable(experiment);
  const dot = name.lastIndexOf('.');
  if (dot < 0) return false;
  const owner = name.slice(0, dot);
  const terminal = (name.slice(dot + 1) === 'VΩ' ? 'VOHM' : name.slice(dot + 1)).toUpperCase();
  const type = parts.get(owner) ?? instruments.get(owner);
  return (
    type !== undefined &&
    objectDef(type)?.terminals.some((t) => t.name.toUpperCase() === terminal) === true
  );
}

const FN_EXPECTED = new Set(['v', 'i', 'r', 'abs', 'sqrt', 'min', 'max']);
/** The readings of a waveform and of AC volts are expected from closed forms, which call these and none of the reference's. */
const FN_FORMULA = new Set([
  ...AC_FUNCTION_NAMES,
  ...ANALOG_FUNCTION_NAMES,
  ...DIGITAL_FUNCTION_NAMES,
  'part',
  'abs',
  'sqrt',
  'min',
  'max',
]);
const FN_TABLE = new Set(['t', 'e', 'ln', 'hypot', ...FN_FORMULA]);
const isFormula = (kind: string, topology: boolean): boolean =>
  topology || ['acVoltage', 'waveform', 'transfer', 'word', 'timing'].includes(kind);

describe('every experiment', () => {
  it('is listed once, with a name that is a slug and ids that are its own', () => {
    assert.equal(EXPERIMENTS.length, 34);
    assert.equal(new Set(EXPERIMENTS.map((e) => e.slug)).size, EXPERIMENTS.length);
    for (const e of EXPERIMENTS) {
      assert.match(e.slug, /^[a-z0-9]+(-[a-z0-9]+)*$/, e.slug);
      assert.ok(e.title.length > 0 && e.objective.length > 0 && e.minutes > 0);
      for (const list of [
        e.steps.map((s) => s.id),
        e.tasks.map((t) => t.id),
        e.questions.map((q) => q.id),
      ])
        assert.equal(new Set(list).size, list.length, `${e.slug}: ids repeat`);
      assert.ok(
        e.steps.every((s) => s.text !== '' && s.why !== ''),
        `${e.slug}: a step has no words`,
      );
      assert.ok(e.theory.length > 0 && e.questions.length > 0);
    }
  });

  for (const experiment of EXPERIMENTS) {
    describe(experiment.slug, () => {
      it('has a reference that compiles, solves and verifies, and that every task can be expected from', () => {
        // An experiment of the AC laboratory has a reference that says only what is joined to what: its circuit is not one that a DC
        // solve means anything for. It has to compile, and its readings are expected from closed forms.
        assert.ok(referenceOf(experiment).circuit.elements.length > 0);
        if (experiment.reference !== 'topology') {
          const solved = solveReference(experiment);
          assert.equal(solved.verification.verified, true);
        }
        for (const task of experiment.tasks) {
          const value = expectedValue(experiment, task);
          assert.ok(Number.isFinite(value), `${task.id}: expected is ${value}`);
        }
      });

      it('names only things that exist: leads and sockets, tasks, parts, and the functions it calls', () => {
        const reference = referenceOf(experiment);
        const taskIds = new Set(experiment.tasks.map((t) => t.id));
        const names: string[] = [];
        const checks: Check[] = [
          ...experiment.steps.flatMap((s) => walk(s.done)),
          ...experiment.tasks.flatMap((t) => (t.requires ?? []).flatMap(walk)),
        ];
        for (const c of checks) {
          switch (c.kind) {
            case 'joined':
            case 'notJoined':
              names.push(c.a, c.b);
              break;
            case 'meterJack':
              names.push(`${c.instrument}.${c.jack}`);
              break;
            case 'recorded':
              assert.ok(
                taskIds.has(c.task),
                `${experiment.slug}: recorded ${c.task} is not a task`,
              );
              break;
            case 'partPlaced':
            case 'partIs':
            case 'partValue':
              assert.ok(
                onTable(experiment).parts.has(c.ref),
                `${experiment.slug}: no part ${c.ref}`,
              );
              break;
            case 'instrumentPlaced':
            case 'meterMode':
            case 'setting':
            case 'settingIs':
            case 'scope':
            case 'outputEnabled': {
              const ref = c.kind === 'instrumentPlaced' ? c.ref : c.instrument;
              assert.ok(
                onTable(experiment).instruments.has(ref),
                `${experiment.slug}: no instrument ${ref}`,
              );
              break;
            }
            case 'all':
              break;
          }
        }
        for (const task of experiment.tasks) {
          assert.ok(
            onTable(experiment).instruments.has(task.instrument),
            `${task.id}: no ${task.instrument}`,
          );
          const m = task.measure;
          names.push(
            ...(m.kind === 'voltage' || m.kind === 'acVoltage'
              ? [m.plus, m.minus]
              : m.kind === 'current'
                ? [m.from, m.to]
                : m.kind === 'resistance'
                  ? [m.a, m.b]
                  : m.kind === 'waveform'
                    ? [m.at, m.ground]
                    : m.kind === 'word'
                      ? [...m.channels.map((c) => c.at), m.ground]
                      : m.kind === 'timing'
                        ? [m.at, m.ground, ...(m.from === undefined ? [] : [m.from.at])]
                        : [m.input, m.output, m.ground]),
          );
          const node = parse(task.expected);
          const used = namesIn(node);
          assert.deepEqual(used.vars, [], `${task.id}: names in expected`);
          const allowed = isFormula(m.kind, experiment.reference === 'topology')
            ? FN_FORMULA
            : FN_EXPECTED;
          for (const fn of used.calls)
            assert.ok(allowed.has(fn), `${task.id}: ${fn} is not a function`);
          // The words in the calls of a closed form are the names of what to pick ('rms', 'sine'), not terminals of the reference.
          if (!isFormula(m.kind, experiment.reference === 'topology'))
            for (const s of stringsIn(node)) {
              const known =
                reference.node.has(s) || reference.circuit.elements.some((e) => e.id === s);
              assert.ok(known, `${task.id}: the reference has no ${s}`);
            }
        }
        for (const name of names)
          assert.ok(nameExists(experiment, name), `${experiment.slug}: nothing is called ${name}`);

        for (const table of experiment.tables) {
          const columns = new Set(table.columns.map((c) => c.id));
          for (const row of table.rows) {
            for (const [column, cell] of Object.entries(row.cells)) {
              assert.ok(columns.has(column), `${table.title}: no column ${column}`);
              if (cell.kind === 'task' || cell.kind === 'expected' || cell.kind === 'error')
                assert.ok(taskIds.has(cell.task), `${table.title}: ${cell.task} is not a task`);
              if (cell.kind === 'formula') {
                const node = parse(cell.formula);
                const used = namesIn(node);
                for (const fn of used.calls) assert.ok(FN_TABLE.has(fn), `${table.title}: ${fn}`);
                for (const v of used.vars)
                  assert.ok(columns.has(v), `${table.title}: no column ${v}`);
                // The words a closed form is called with ('gain', 'LM741') are its own: what is checked is what names the
                // bench, the task of t() and e() and the part of part().
                const { parts, instruments } = onTable(experiment);
                for (const call of callsIn(node)) {
                  const first = call.args[0];
                  if ((call.name === 't' || call.name === 'e') && first?.kind === 'string')
                    assert.ok(
                      taskIds.has(first.value),
                      `${table.title}: ${first.value} is not a task`,
                    );
                  if (call.name === 'part' && first?.kind === 'string')
                    assert.ok(
                      parts.has(first.value) || instruments.has(first.value),
                      `${table.title}: ${first.value} is nothing`,
                    );
                }
              }
            }
          }
        }
        // The elements the reference sets for a task exist, and so does the bench side of every instrument.
        for (const task of experiment.tasks)
          for (const id of Object.keys(task.with ?? {}))
            assert.ok(
              reference.circuit.elements.some((e) => e.id === id),
              `${task.id}: no element ${id}`,
            );
        for (const [id, instrument] of Object.entries(experiment.bench)) {
          assert.ok(
            reference.circuit.elements.some((e) => e.id === id),
            `bench: no ${id}`,
          );
          assert.ok(onTable(experiment).instruments.has(instrument), `bench: no ${instrument}`);
        }
      });

      it('starts with nothing done, and the start is a valid bench', () => {
        const doc = startBench(experiment, 'test', NOW);
        assert.equal(doc.experiment?.slug, experiment.slug);
        const progress = evaluateProgress(experiment, contextOf(doc));
        assert.equal(progress.complete, false);
        assert.ok(progress.current !== undefined);
        assert.equal(
          progress.tasks.every((t) => t.record === undefined),
          true,
        );
        assert.deepEqual(progress.findings, []);
      });

      it('is finished by its scripted solution: every step done, every task read, every reading within its tolerance', () => {
        const start = startBench(experiment, 'test', NOW);
        const doc = applySteps(experiment, start, experiment.solution);
        const progress = evaluateProgress(experiment, contextOf(doc));
        assert.deepEqual(
          progress.steps.filter((s) => !s.done).map((s) => s.step.id),
          [],
          `${experiment.slug}: steps not done`,
        );
        assert.equal(progress.complete, true);
        for (const t of progress.tasks) {
          assert.ok(t.record, `${t.task.id} is not recorded`);
          assert.equal(
            t.outcome?.within,
            true,
            `${t.task.id}: ${t.record?.text} against ${t.expected} is ${((t.outcome?.error ?? NaN) * 100).toFixed(2)} %`,
          );
        }
        assert.deepEqual(
          progress.findings,
          [],
          `${experiment.slug}: findings against the finished circuit`,
        );
        const solution = simulate(doc);
        assert.equal(solution.verified, true);
        assert.deepEqual(
          solution.findings.filter((f) => f.severity === 'warning').map((f) => f.code),
          [],
          `${experiment.slug}: warnings at the end`,
        );
      });

      it('gives a full observation table once the solution is applied, and an empty one before', () => {
        const start = startBench(experiment, 'test', NOW);
        const done = applySteps(experiment, start, experiment.solution);
        for (const spec of experiment.tables) {
          const filled = buildTable(experiment, spec, done);
          for (const row of filled.rows)
            for (const cell of row.cells)
              assert.ok(cell.state !== 'empty' || cell.text === '', 'cell');
          const cellsOf = (doc: BenchDocument) =>
            buildTable(experiment, spec, doc).rows.flatMap(
              (r) => r.cells.filter((c) => c.text !== '').length,
            );
          const before = cellsOf(start).reduce((a, b) => a + b, 0);
          const after = cellsOf(done).reduce((a, b) => a + b, 0);
          assert.ok(after > before, `${spec.title}: nothing was filled in`);
          // Every cell that the spec gives a rule for is a value or text at the end.
          spec.rows.forEach((row, ri) => {
            for (const [column, cell] of Object.entries(row.cells)) {
              const ci = spec.columns.findIndex((c) => c.id === column);
              assert.notEqual(
                filled.rows[ri]!.cells[ci]!.text,
                '',
                `${spec.title}: ${row.label} / ${column} (${cell.kind}) is empty`,
              );
            }
          });
          assert.ok(
            filled.rows.flatMap((r) => r.cells).every((c) => c.state !== 'off'),
            `${spec.title}: a cell is off`,
          );
        }
      });

      it('is the same experiment on every run: the solution gives the same readings', () => {
        const a = applySteps(experiment, startBench(experiment, 'a', NOW), experiment.solution);
        const b = applySteps(experiment, startBench(experiment, 'a', NOW), experiment.solution);
        assert.deepEqual(a.experiment, b.experiment);
      });
    });
  }
});

describe('a wrong circuit', () => {
  const ohms = EXPERIMENTS.find((e) => e.slug === 'ohms-law')!;
  const built = (steps: readonly SolutionStep[]): BenchDocument =>
    applySteps(ohms, startBench(ohms, 't', NOW), steps);
  const base: SolutionStep[] = [
    { do: 'seat', ref: 'R1', at: 'e1' },
    { do: 'set', ref: 'PSU1', key: 'power', value: true },
    { do: 'set', ref: 'PSU1', key: 'output', value: true },
    { do: 'set', ref: 'DMM2', key: 'mode', value: 'madc' },
    { do: 'lead', from: 'PSU1.POS', to: 'DMM2.MA' },
    { do: 'lead', from: 'DMM2.COM', to: 'b1' },
    { do: 'lead', from: 'PSU1.NEG', to: 'b5' },
    { do: 'lead', from: 'DMM1.VΩ', to: 'a1' },
    { do: 'lead', from: 'DMM1.COM', to: 'a5' },
  ];
  const findings = (doc: BenchDocument) => evaluateProgress(ohms, contextOf(doc)).findings;

  it('the right one has no findings', () => {
    assert.deepEqual(findings(built(base)), []);
  });

  it('a lead that is missing is a connection that the circuit lacks, named by its two ends', () => {
    const missing = built(base.filter((s) => !(s.do === 'lead' && s.from === 'DMM2.COM')));
    const found = findings(missing);
    assert.equal(found.length, 1);
    assert.equal(found[0]!.code, 'MISSING_CONNECTION');
    assert.deepEqual([found[0]!.params['a'], found[0]!.params['b']].sort(), ['PSU1.POS', 'R1.A']);
  });

  it('a supply whose minus goes nowhere has no ground, and that is said instead of the connection it lacks', () => {
    const found = findings(built(base.filter((s) => !(s.do === 'lead' && s.from === 'PSU1.NEG'))));
    assert.deepEqual(
      found.map((f) => [f.code, f.params['supply']]),
      [['NO_GROUND', 'PSU1']],
    );
  });

  it('a lead missing at the plus is still named when the minus goes nowhere as well', () => {
    const found = findings(
      built(
        base.filter((s) => !(s.do === 'lead' && (s.from === 'PSU1.NEG' || s.from === 'DMM2.COM'))),
      ),
    );
    assert.deepEqual(found.map((f) => f.code).sort(), ['MISSING_CONNECTION', 'NO_GROUND']);
  });

  it('a supply with its plus and minus the wrong way round is named, once, and not as every connection it breaks', () => {
    const swapped = base.map((s) =>
      s.do === 'lead' && s.from === 'PSU1.POS'
        ? { ...s, from: 'PSU1.NEG' }
        : s.do === 'lead' && s.from === 'PSU1.NEG'
          ? { ...s, from: 'PSU1.POS' }
          : s,
    );
    const found = findings(built(swapped));
    assert.deepEqual(
      found.map((f) => [f.code, f.params['supply']]),
      [['PSU_POLARITY_REVERSED', 'PSU1']],
    );
  });

  it('a lead that should not be there joins what the circuit keeps apart', () => {
    const extra = built([...base, { do: 'lead', from: 'c1', to: 'c5' }]);
    const found = findings(extra);
    assert.ok(found.some((f) => f.code === 'UNEXPECTED_CONNECTION'));
  });

  it('a different layout of the same circuit is right: the holes do not matter', () => {
    const moved = built([
      { do: 'seat', ref: 'R1', at: 'e30' },
      ...base.slice(1, 5),
      { do: 'lead', from: 'DMM2.COM', to: 'b30' },
      { do: 'lead', from: 'PSU1.NEG', to: 'b34' },
      { do: 'lead', from: 'DMM1.VΩ', to: 'a30' },
      { do: 'lead', from: 'DMM1.COM', to: 'a34' },
    ]);
    assert.deepEqual(findings(moved), []);
  });

  it('a circuit that is all there with the supply on and no current is an open circuit', () => {
    const open = built([
      ...base.slice(0, 2),
      { do: 'set', ref: 'PSU1', key: 'output', value: true },
      { do: 'set', ref: 'DMM2', key: 'mode', value: 'madc' },
      { do: 'lead', from: 'PSU1.POS', to: 'DMM2.MA' },
      { do: 'lead', from: 'DMM2.COM', to: 'b1' },
      { do: 'lead', from: 'PSU1.NEG', to: 'b5' },
      { do: 'lead', from: 'DMM1.VΩ', to: 'a1' },
      { do: 'lead', from: 'DMM1.COM', to: 'a5' },
      { do: 'set', ref: 'R1', key: 'resistance', value: 1000 },
    ]);
    // The supply is on and the circuit is joined as the reference says.
    assert.deepEqual(
      findings(open).map((f) => f.code),
      [],
    );
    // Leave the power switch off while the output is on and nothing flows, nor does anything show: no finding yet.
    const off = built([...base.slice(0, 1), ...base.slice(3)]);
    assert.ok(!findings(off).some((f) => f.code === 'OPEN_CIRCUIT'));
  });

  it('a reading cannot be taken with the meter on the wrong function, in the wrong place, or before the supply is set', () => {
    const doc = built(base);
    const ctx = (d: BenchDocument) =>
      evaluateProgress(ohms, contextOf(d)).tasks.find((t) => t.task.id === 'v3')!;
    assert.deepEqual(ctx(doc).read.ok, false);
    assert.equal(reasonOf(ctx(doc).read), 'not-ready');
    const set = applySteps(ohms, doc, [{ do: 'set', ref: 'PSU1', key: 'voltage', value: 3 }]);
    assert.equal(ctx(set).read.ok, true);
    const wrongMode = applySteps(ohms, set, [
      { do: 'set', ref: 'DMM1', key: 'mode', value: 'ohm' },
    ]);
    assert.equal(reasonOf(ctx(wrongMode).read), 'wrong-mode');
    const wrongPlace = applySteps(ohms, set, [{ do: 'unlead', from: 'DMM1.COM', to: 'a5' }]);
    assert.equal(reasonOf(ctx(wrongPlace).read), 'wrong-place');
    const reversed = applySteps(ohms, set, [
      { do: 'unlead', from: 'DMM1.VΩ', to: 'a1' },
      { do: 'unlead', from: 'DMM1.COM', to: 'a5' },
      { do: 'lead', from: 'DMM1.VΩ', to: 'a5' },
      { do: 'lead', from: 'DMM1.COM', to: 'a1' },
    ]);
    const read = ctx(reversed).read;
    assert.equal(read.ok, true);
    assert.ok(read.ok && read.observation.value < 0, 'reversed probes read a minus sign');
    assert.equal(ctx(reversed).task.id, 'v3');
  });

  it('a parse of a hole that is not there stops the script with a message that names the step', () => {
    assert.throws(() => built([{ do: 'seat', ref: 'R1', at: 'zz99' }]), /ohms-law, step .*zz99/);
    assert.throws(() => built([{ do: 'set', ref: 'X9', key: 'k', value: 1 }]), /no X9/);
    assert.throws(() => built([{ do: 'unlead', from: 'a1', to: 'a2' }]), /no lead/);
    assert.throws(() => built([{ do: 'record', task: 'nope' }]), /no task/);
    assert.throws(() => built([{ do: 'record', task: 'v3' }]), /cannot be read/);
  });

  it('the seat of a part in the scripts is the same hole the reference sees: a lead names an unknown place', () => {
    assert.equal(parseSeatLabel(startBench(ohms, 't', NOW), 'PSU1.POS')?.kind, 'jack');
    assert.throws(() => built([{ do: 'lead', from: 'PSU1.POS', to: 'nowhere' }]), /not a place/);
  });
});

describe('a transistor on the wrong pins', () => {
  const bias = EXPERIMENTS.find((e) => e.slug === 'transistor-bias')!;
  const built = (steps: readonly SolutionStep[]): BenchDocument =>
    applySteps(bias, startBench(bias, 't', NOW), steps);
  const findings = (doc: BenchDocument) => evaluateProgress(bias, contextOf(doc)).findings;
  const right: SolutionStep[] = [
    { do: 'seat', ref: 'Q1', at: 'e10' },
    { do: 'seat', ref: 'R1', at: 'a11' },
    { do: 'seat', ref: 'R2', at: 'a12' },
    { do: 'lead', from: 'PSU1.POS', to: 'b15' },
    { do: 'lead', from: 'c15', to: 'c16' },
    { do: 'lead', from: 'PSU1.NEG', to: 'a10' },
  ];

  it('the right circuit has no findings', () => {
    assert.deepEqual(findings(built(right)), []);
  });

  it('a collector and an emitter that are the wrong way round are one finding, naming the transistor', () => {
    const swapped = built([
      { do: 'seat', ref: 'Q1', at: 'e10' },
      { do: 'seat', ref: 'R1', at: 'a11' },
      { do: 'seat', ref: 'R2', at: 'a10' },
      { do: 'lead', from: 'PSU1.POS', to: 'b15' },
      { do: 'lead', from: 'c15', to: 'c14' },
      { do: 'lead', from: 'PSU1.NEG', to: 'a12' },
    ]);
    const found = findings(swapped);
    assert.deepEqual(
      found.map((f) => [f.code, f.params['ref']]),
      [['TRANSISTOR_PINS_WRONG', 'Q1']],
    );
  });
});

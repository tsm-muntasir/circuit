import { formatValue } from '@eee/circuit-engine';
import type { BenchDocument } from '@eee/lab-core';
import { ExprError, MissingValue, evaluate, parse } from './expr.ts';
import { compareReading, expectedValue } from './progress.ts';
import type { Experiment, TableSpec, Task } from './types.ts';

/**
 * The observation table, filled from what was read and what the reference says (docs/virtual-lab/05 section 6). A cell
 * is empty until what it needs has been recorded. A formula cell works out a number from other cells of its row and
 * from the readings, with the same expression language as the expected values.
 */

export interface BuiltCell {
  text: string;
  /** The number behind the text, when there is one. */
  value?: number;
  /** `off` when the reading is not within the tolerance of the task. */
  state: 'empty' | 'ok' | 'off';
}

export interface BuiltTable {
  title: string;
  columns: { id: string; label: string; unit: string }[];
  rows: { label: string; cells: BuiltCell[] }[];
}

const EMPTY: BuiltCell = { text: '', state: 'empty' };

export function buildTable(
  experiment: Experiment,
  spec: TableSpec,
  doc: BenchDocument,
): BuiltTable {
  const records = new Map((doc.experiment?.records ?? []).map((r) => [r.task, r]));
  const tasks = new Map<string, Task>(experiment.tasks.map((t) => [t.id, t]));

  const rows = spec.rows.map((row) => {
    const vars: Record<string, number> = {};
    const cells = spec.columns.map((column): BuiltCell => {
      const cell = row.cells[column.id];
      if (cell === undefined) return EMPTY;
      switch (cell.kind) {
        case 'text':
          return { text: cell.text, state: 'ok' };
        case 'task': {
          const record = records.get(cell.task);
          if (record === undefined) return EMPTY;
          vars[column.id] = record.value;
          const task = tasks.get(cell.task)!;
          const outcome = compareReading(
            task.tolerance,
            record.value,
            record.expected ?? expectedValue(experiment, task, doc),
            task.signed === true,
          );
          return { text: record.text, value: record.value, state: outcome.within ? 'ok' : 'off' };
        }
        case 'expected': {
          const task = tasks.get(cell.task)!;
          const value = records.get(cell.task)?.expected ?? expectedValue(experiment, task, doc);
          vars[column.id] = value;
          return { text: formatValue(value, task.unit, { digits: 4 }), value, state: 'ok' };
        }
        case 'error': {
          const record = records.get(cell.task);
          if (record === undefined) return EMPTY;
          const task = tasks.get(cell.task)!;
          const outcome = compareReading(
            task.tolerance,
            record.value,
            record.expected ?? expectedValue(experiment, task, doc),
            task.signed === true,
          );
          const percent = outcome.error * 100;
          vars[column.id] = percent;
          return {
            text: Number.isFinite(percent) ? `${percent.toFixed(2)} %` : '—',
            value: percent,
            state: outcome.within ? 'ok' : 'off',
          };
        }
        case 'formula': {
          try {
            const value = evaluate(parse(cell.formula), {
              vars,
              fns: {
                t: (id) => {
                  const record = records.get(String(id));
                  if (record === undefined) throw new MissingValue(`${id} is not recorded.`);
                  return record.value;
                },
                e: (id) => {
                  const task = tasks.get(String(id));
                  if (task === undefined) throw new ExprError(`There is no task ${id}.`);
                  return records.get(String(id))?.expected ?? expectedValue(experiment, task, doc);
                },
                part: (ref, key) => {
                  const value = doc.parts.find((p) => p.ref === ref)?.params[String(key)];
                  if (typeof value !== 'number') throw new MissingValue(`${ref} has no ${key}.`);
                  return value;
                },
                abs: (x) => Math.abs(Number(x)),
                sqrt: (x) => Math.sqrt(Number(x)),
                ln: (x) => Math.log(Number(x)),
                hypot: (a, b) => Math.hypot(Number(a), Number(b)),
              },
            });
            if (!Number.isFinite(value)) return EMPTY;
            vars[column.id] = value;
            return {
              text:
                cell.unit === ''
                  ? String(Number(value.toPrecision(cell.digits ?? 4)))
                  : formatValue(value, cell.unit, { digits: cell.digits ?? 4 }),
              value,
              state: 'ok',
            };
          } catch (error) {
            if (error instanceof MissingValue) return EMPTY;
            throw error;
          }
        }
      }
    });
    return { label: row.label, cells };
  });
  return {
    title: spec.title,
    columns: spec.columns.map((c) => ({ id: c.id, label: c.label, unit: c.unit ?? '' })),
    rows,
  };
}

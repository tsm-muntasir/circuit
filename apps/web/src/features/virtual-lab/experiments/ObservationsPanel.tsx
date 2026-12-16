import { buildTable } from '@eee/lab-experiments';
import { useMemo } from 'react';
import { useT } from '../../../i18n';
import { useBenchStore } from '../state/benchStore';
import { useExperimentStore } from '../state/experimentStore';

/**
 * The observation tables of the experiment. A cell is empty until what it needs has been recorded, and a reading that
 * is outside the tolerance of its task is marked in words as well as in colour.
 */
export function ObservationsPanel() {
  const t = useT();
  const experiment = useExperimentStore((s) => s.experiment);
  const progress = useExperimentStore((s) => s.progress);
  const doc = useBenchStore((s) => s.history.present);
  const tables = useMemo(
    () =>
      experiment === null ? [] : experiment.tables.map((spec) => buildTable(experiment, spec, doc)),
    // The tables depend on the readings and on the values of parts, which `progress` follows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [experiment, progress, doc.experiment, doc.parts],
  );
  if (experiment === null) return null;
  return (
    <div className="vlab-observations">
      {tables.map((table) => (
        <div key={table.title} className="table-responsive mb-2">
          <table className="table table-sm table-bordered mb-0">
            <caption className="caption-top small">{table.title}</caption>
            <thead>
              <tr>
                <td aria-hidden="true" />
                {table.columns.map((c) => (
                  <th key={c.id} scope="col">
                    {c.label}
                    {c.unit !== '' && <span className="text-secondary"> ({c.unit})</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row) => (
                <tr key={row.label}>
                  <th scope="row">{row.label}</th>
                  {row.cells.map((cell, i) => (
                    <td
                      key={table.columns[i]!.id}
                      className={`mono${cell.state === 'off' ? ' table-warning' : ''}`}
                    >
                      {cell.text}
                      {cell.state === 'off' && (
                        <span className="visually-hidden"> {t('vlab.exp.outside')}</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

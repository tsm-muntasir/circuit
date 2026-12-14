import { COMPONENT_DEFS, currentDocument } from '@eee/circuit-engine';
import type { Diagnostic } from '@eee/circuit-engine';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { Compiled } from '../hooks/useCompiled';
import { ResultsView } from '../../analysis/components/ResultsView';
import { summarise } from '../../analysis/logic/run';
import { useAnalysisStore } from '../../analysis/store/analysisStore';
import { useDesignerStore } from '../store/designerStore';
import { SaveResultButton } from '../../runs/SaveResultButton';
import { ConnectionsForm } from './ConnectionsForm';

type Tab = 'problems' | 'parts' | 'results';

const ICON: Record<Diagnostic['severity'], { icon: string; label: string }> = {
  error: { icon: 'x-octagon-fill', label: 'Error' },
  warning: { icon: 'exclamation-triangle-fill', label: 'Warning' },
  info: { icon: 'info-circle-fill', label: 'Note' },
};

const RANK: Record<Diagnostic['severity'], number> = { error: 0, warning: 1, info: 2 };

/** Bottom drawer: problems found while compiling, and an outline of the parts and their nodes. */
export function BottomPanel({
  compiled,
  onShowAnalysis,
}: {
  compiled: Compiled;
  onShowAnalysis?: () => void;
}) {
  const [tab, setTab] = useState<Tab>('problems');
  const outcome = useAnalysisStore((s) => s.outcome);
  const outcomeId = useAnalysisStore((s) => s.outcomeId);
  const ranOn = useAnalysisStore((s) => s.ranOn);
  const status = useAnalysisStore((s) => s.status);
  const document = useDesignerStore((s) => currentDocument(s.session));
  const lastStatus = useRef(status);
  // Show the results as soon as an analysis finishes.
  useEffect(() => {
    if (lastStatus.current === 'running' && status === 'done') setTab('results');
    lastStatus.current = status;
  }, [status]);
  const summary = useMemo(() => (outcome === null ? null : summarise(outcome)), [outcome]);
  const problems = [...compiled.diagnostics].sort((a, b) => RANK[a.severity] - RANK[b.severity]);
  const errorCount = problems.filter((d) => d.severity === 'error').length;
  const warningCount = problems.filter((d) => d.severity === 'warning').length;

  return (
    <section className="panel designer__bottom-panel" aria-label="Results and problems">
      <div className="nav nav-tabs" role="tablist" aria-label="Bottom panel">
        <button
          type="button"
          role="tab"
          id="tab-problems"
          aria-selected={tab === 'problems'}
          aria-controls="panel-problems"
          className={`nav-link${tab === 'problems' ? ' active' : ''}`}
          onClick={() => setTab('problems')}
        >
          Problems{' '}
          <span className="badge text-bg-secondary">
            {errorCount > 0
              ? `${errorCount} errors`
              : warningCount > 0
                ? `${warningCount} warnings`
                : 'none'}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          id="tab-parts"
          aria-selected={tab === 'parts'}
          aria-controls="panel-parts"
          className={`nav-link${tab === 'parts' ? ' active' : ''}`}
          onClick={() => setTab('parts')}
        >
          Parts
        </button>
        <button
          type="button"
          role="tab"
          id="tab-results"
          aria-selected={tab === 'results'}
          aria-controls="panel-results"
          className={`nav-link${tab === 'results' ? ' active' : ''}`}
          onClick={() => setTab('results')}
        >
          Results
        </button>
      </div>

      {tab === 'results' ? (
        <div id="panel-results" role="tabpanel" aria-labelledby="tab-results" className="pt-2">
          {summary === null || outcomeId === null ? (
            <p className="small mb-0">
              No result yet. Choose an analysis in the{' '}
              <button
                type="button"
                className="btn btn-link btn-sm p-0 align-baseline"
                onClick={onShowAnalysis}
              >
                Analysis tab
              </button>{' '}
              and press Solve.
            </p>
          ) : (
            <>
              <SaveResultButton />
              <ResultsView
                analysisId={outcomeId}
                summary={summary}
                circuit={compiled.circuit}
                stale={ranOn !== document}
              />
            </>
          )}
        </div>
      ) : tab === 'problems' ? (
        <div id="panel-problems" role="tabpanel" aria-labelledby="tab-problems" className="pt-2">
          <ProblemList problems={problems} compiled={compiled} />
        </div>
      ) : (
        <div id="panel-parts" role="tabpanel" aria-labelledby="tab-parts" className="pt-2">
          <PartsTable compiled={compiled} />
          <ConnectionsForm terminalNodes={compiled.terminalNodes} />
        </div>
      )}
    </section>
  );
}

function ProblemList({ problems, compiled }: { problems: Diagnostic[]; compiled: Compiled }) {
  const setSelection = useDesignerStore((s) => s.setSelection);
  return (
    <>
      {compiled.circuit !== undefined && (
        <p className="small text-secondary mb-2" role="status">
          Compiled: {compiled.circuit.nodes.length} nodes, {compiled.circuit.elements.length}{' '}
          elements.
        </p>
      )}
      {problems.length === 0 ? (
        <p className="small mb-0">No problems found.</p>
      ) : (
        <ul className="problems list-unstyled mb-0">
          {problems.map((problem, index) => (
            <li key={`${problem.code}-${index}`}>
              <button
                type="button"
                className="problems__item"
                onClick={() =>
                  setSelection({
                    componentIds: problem.componentIds ?? [],
                    wireIds: problem.wireIds ?? [],
                    junctionIds: problem.junctionIds ?? [],
                  })
                }
              >
                <i
                  className={`bi bi-${ICON[problem.severity].icon} problems__icon problems__icon--${problem.severity}`}
                  aria-hidden="true"
                />
                <span className="visually-hidden">{ICON[problem.severity].label}: </span>
                <span>
                  {problem.message}
                  {problem.suggestion !== undefined && (
                    <span className="text-secondary"> {problem.suggestion}</span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** One row of the parts table. Equal text means no redraw, so an edit redraws the rows it changes, not all of them. */
const PartRow = memo(function PartRow({
  id,
  reference,
  label,
  nodes,
}: {
  id: string;
  reference: string;
  label: string;
  nodes: string;
}) {
  const setSelection = useDesignerStore((s) => s.setSelection);
  return (
    <tr>
      <th scope="row">
        <button
          type="button"
          className="btn btn-link btn-sm p-0"
          onClick={() => setSelection({ componentIds: [id] })}
        >
          {reference}
        </button>
      </th>
      <td>{label}</td>
      <td className="mono">{nodes}</td>
    </tr>
  );
});

function PartsTable({ compiled }: { compiled: Compiled }) {
  const doc = useDesignerStore((s) => currentDocument(s.session));
  const parts = Object.values(doc.components).sort((a, b) =>
    a.ref.localeCompare(b.ref, undefined, { numeric: true }),
  );
  if (parts.length === 0) return <p className="small mb-0">The circuit has no parts yet.</p>;
  return (
    <table className="table table-sm table-borderless small mb-0">
      <caption className="visually-hidden">
        Parts and the node each terminal is connected to
      </caption>
      <thead>
        <tr>
          <th scope="col">Reference</th>
          <th scope="col">Part</th>
          <th scope="col">Terminals and nodes</th>
        </tr>
      </thead>
      <tbody>
        {parts.map((part) => (
          <PartRow
            key={part.id}
            id={part.id}
            reference={part.ref}
            label={COMPONENT_DEFS[part.type].label}
            nodes={COMPONENT_DEFS[part.type].terminals
              .map(
                (terminal) =>
                  `${terminal}: ${compiled.terminalNodes[`${part.id}.${terminal}`] ?? 'not connected'}`,
              )
              .join(', ')}
          />
        ))}
      </tbody>
    </table>
  );
}

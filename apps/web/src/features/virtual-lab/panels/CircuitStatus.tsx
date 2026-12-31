import { useState } from 'react';
import { useT } from '../../../i18n';
import { useBenchStore } from '../state/benchStore';
import { useFindings } from '../state/findings';
import { FindingLine } from './ConnectionsPanel';

/**
 * The state of the circuit, over a corner of the bench: whether the simulation is working, how many things are wrong
 * with the wiring or the solved circuit, and each of them in words with a way to select what it is about. Anything the
 * bench refused to do, such as a wire across a supply, is said here at once.
 */
export function CircuitStatus() {
  const t = useT();
  const { doc, findings, hidden } = useFindings();
  const solving = useBenchStore((s) => s.solving);
  const notice = useBenchStore((s) => s.notice);
  const [open, setOpen] = useState(false);

  const warnings = findings.filter((f) => f.severity === 'warning').length;
  const notes = findings.length - warnings;
  const empty = doc.parts.length + doc.instruments.length + doc.wires.length === 0;
  const state = hidden ? 'hidden' : warnings > 0 ? 'warning' : notes > 0 ? 'note' : 'ok';
  const summary = hidden
    ? t('vlab.status.hidden')
    : empty
      ? t('vlab.status.empty')
      : warnings > 0
        ? t('vlab.status.warnings', { count: warnings })
        : notes > 0
          ? t('vlab.status.notes', { count: notes })
          : t('vlab.status.ok');

  return (
    <div className="vlab-status">
      {notice !== null && (
        <div className="vlab-status__notice" role="alert">
          <i className="bi bi-shield-exclamation" aria-hidden="true" />{' '}
          {t(notice.key, notice.params)}
        </div>
      )}
      {open && findings.length > 0 && (
        <ul id="vlab-status-list" className="vlab-status__list list-unstyled small mb-1">
          {findings.map((f, i) => (
            <FindingLine key={`${f.code}-${i}`} doc={doc} finding={f} />
          ))}
        </ul>
      )}
      <button
        type="button"
        className="vlab-status__button"
        data-state={state}
        aria-expanded={open}
        aria-controls="vlab-status-list"
        disabled={findings.length === 0}
        onClick={() => setOpen(!open)}
      >
        <span className="vlab-status__dot" aria-hidden="true" />
        <span role="status">{summary}</span>
        {solving && <span className="text-secondary"> · {t('vlab.status.solving')}</span>}
      </button>
    </div>
  );
}

import {
  WIRE_COLOURS,
  findBreadboardModel,
  parseSeatLabel,
  resolveNets,
  seatLabel,
  structuralFindings,
} from '@eee/lab-core';
import type { BenchDocument, Finding, FindingCode, Net, WireColour } from '@eee/lab-core';
import { useId, useMemo, useState } from 'react';
import { useT } from '../../../i18n';
import type { MessageKey } from '../../../i18n';
import { WIRE_COLOUR_WORD } from '../names';
import { ERROR_KEY, useBenchStore } from '../state/benchStore';

const FINDING_KEY: Record<FindingCode, MessageKey> = {
  PART_SHORTED_BY_STRIP: 'vlab.finding.shorted',
  WIRE_END_FREE: 'vlab.finding.wireFree',
  WIRE_REDUNDANT: 'vlab.finding.wireRedundant',
  PART_NOT_SEATED: 'vlab.finding.notSeated',
  HOLE_CONFLICT: 'vlab.finding.conflict',
};

/** What a strip is called to a person: the column and its side of the gap, or the rail and which part of it. */
function stripName(
  t: ReturnType<typeof useT>,
  doc: BenchDocument,
  boardId: string,
  strip: string,
): string {
  const board = doc.boards.find((b) => b.id === boardId);
  const model = board === undefined ? undefined : findBreadboardModel(board.model);
  const where = doc.boards.length > 1 ? `${boardId}: ` : '';
  const column = /^([LR])(\d+)$/.exec(strip);
  if (column !== null) {
    const rows = model === undefined ? [] : column[1] === 'L' ? model.rowsTop : model.rowsBottom;
    return `${where}${t('vlab.nets.column', {
      column: Number(column[2]),
      from: rows[0] ?? '',
      to: rows[rows.length - 1] ?? '',
    })}`;
  }
  const rail = /^(rp|rn)-(top|bot)#?(\d*)/.exec(strip);
  const mark =
    rail === null ? strip : `${rail[2] === 'top' ? 'T' : 'B'}${rail[1] === 'rp' ? '+' : '-'}`;
  const segment =
    rail !== null && rail[3] !== '' && (model?.rails[0]?.segments.length ?? 1) > 1
      ? Number(rail[3]) + 1
      : 0;
  return `${where}${segment === 0 ? t('vlab.nets.rail', { name: mark }) : t('vlab.nets.railPart', { name: mark, part: segment })}`;
}

function NetLine({ doc, net }: { doc: BenchDocument; net: Net }) {
  const t = useT();
  const leads = net.terminals
    .map((x) => `${doc.parts.find((p) => p.id === x.partId)?.ref ?? x.partId}.${x.terminal}`)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return (
    <li>
      <span className="mono">{leads.length === 0 ? t('vlab.nets.noLeads') : leads.join(', ')}</span>
      <span className="text-secondary">
        {' · '}
        {net.strips.map((s) => stripName(t, doc, s.boardId, s.strip)).join('; ')}
        {net.wires.length > 0 && ` · ${t('vlab.nets.wires', { count: net.wires.length })}`}
      </span>
    </li>
  );
}

function FindingLine({ doc, finding }: { doc: BenchDocument; finding: Finding }) {
  const t = useT();
  const send = useBenchStore((s) => s.send);
  const params = { ...finding.params };
  if (finding.code === 'WIRE_END_FREE') {
    const wire = doc.wires.find((w) => w.id === finding.params['id']);
    params['name'] =
      wire === undefined
        ? String(finding.params['id'])
        : `${seatLabel(doc, wire.a)} → ${seatLabel(doc, wire.b)}`;
  }
  return (
    <li className={finding.severity === 'warning' ? 'text-warning-emphasis' : 'text-secondary'}>
      <i
        className={`bi ${finding.severity === 'warning' ? 'bi-exclamation-triangle-fill' : 'bi-info-circle'} me-1`}
        aria-hidden="true"
      />
      <span className="visually-hidden">
        {t(finding.severity === 'warning' ? 'vlab.console.warning' : 'vlab.console.note')}:{' '}
      </span>
      {t(FINDING_KEY[finding.code], params)}{' '}
      <button
        type="button"
        className="btn btn-link btn-sm p-0 align-baseline"
        onClick={() => send({ type: 'select', refs: finding.objects, additive: false })}
      >
        {t('vlab.finding.select')}
      </button>
    </li>
  );
}

/**
 * What is connected to what, and what is wrong with it, as text. The same facts the picture tints, for anyone who
 * cannot see the picture. It also adds a wire between two holes named by their printed names, which is the way to
 * wire the bench without a pointer.
 */
export function ConnectionsPanel() {
  const t = useT();
  const doc = useBenchStore((s) => s.history.present);
  const edit = useBenchStore((s) => s.edit);
  const send = useBenchStore((s) => s.send);
  const wireColour = useBenchStore((s) => s.ui.wireColour);
  const id = useId();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [colour, setColour] = useState<WireColour>(wireColour);
  const [message, setMessage] = useState('');

  const nets = useMemo(() => resolveNets(doc), [doc]);
  const findings = useMemo(() => structuralFindings(doc, nets), [doc, nets]);
  const shown = nets.nets.filter((n) => n.terminals.length > 0 || n.wires.length > 0);

  const addWire = (event: React.FormEvent): void => {
    event.preventDefault();
    const a = parseSeatLabel(doc, from);
    const b = parseSeatLabel(doc, to);
    if (a === undefined || b === undefined) {
      setMessage(t('vlab.connect.notHole'));
      return;
    }
    const error = edit({ type: 'addWire', a, b, colour }, { select: true });
    if (error !== undefined) {
      setMessage(t(ERROR_KEY[error]));
      return;
    }
    setMessage(t('vlab.connect.done', { from: seatLabel(doc, a), to: seatLabel(doc, b) }));
    setFrom('');
    setTo('');
  };

  return (
    <div className="vlab-connections">
      <form onSubmit={addWire} aria-labelledby={`${id}-title`} className="mb-2">
        <h3 id={`${id}-title`} className="h6">
          {t('vlab.connect.title')}
        </h3>
        <div className="d-flex flex-wrap align-items-end gap-2">
          <div>
            <label className="form-label small mb-1" htmlFor={`${id}-from`}>
              {t('vlab.connect.from')}
            </label>
            <input
              id={`${id}-from`}
              className="form-control form-control-sm mono"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              autoComplete="off"
              placeholder="a10"
            />
          </div>
          <div>
            <label className="form-label small mb-1" htmlFor={`${id}-to`}>
              {t('vlab.connect.to')}
            </label>
            <input
              id={`${id}-to`}
              className="form-control form-control-sm mono"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              autoComplete="off"
              placeholder="T+5"
            />
          </div>
          <div>
            <label className="form-label small mb-1" htmlFor={`${id}-colour`}>
              {t('vlab.wire.colour')}
            </label>
            <select
              id={`${id}-colour`}
              className="form-select form-select-sm"
              value={colour}
              onChange={(e) => setColour(e.target.value as WireColour)}
            >
              {WIRE_COLOURS.map((c) => (
                <option key={c} value={c}>
                  {t(WIRE_COLOUR_WORD[c])}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className="btn btn-sm btn-outline-primary">
            {t('vlab.connect.submit')}
          </button>
        </div>
        <p className="small text-secondary mb-0 mt-1">{t('vlab.connect.help')}</p>
        <p className="small mb-0" role="status" aria-live="polite">
          {message}
        </p>
      </form>

      <div className="row g-3">
        <div className="col-12 col-xl-6">
          <h3 className="h6">{t('vlab.finding.title')}</h3>
          {findings.length === 0 ? (
            <p className="small mb-0">{t('vlab.finding.none')}</p>
          ) : (
            <ul className="list-unstyled small mb-0">
              {findings.map((f, i) => (
                <FindingLine key={`${f.code}-${i}`} doc={doc} finding={f} />
              ))}
            </ul>
          )}
        </div>
        <div className="col-12 col-xl-6">
          <h3 className="h6">{t('vlab.nets.title')}</h3>
          {shown.length === 0 ? (
            <p className="small mb-0">{t('vlab.nets.none')}</p>
          ) : (
            <ul className="list-unstyled small mb-0">
              {shown.map((n) => (
                <NetLine key={n.id} doc={doc} net={n} />
              ))}
            </ul>
          )}
        </div>
      </div>

      {doc.wires.length > 0 && (
        <div className="mt-2">
          <h3 className="h6">{t('vlab.wire.list')}</h3>
          <ul className="list-unstyled small mb-0">
            {doc.wires.map((w) => (
              <li key={w.id} className="d-flex align-items-center gap-2 mb-1">
                <span className="mono">
                  {seatLabel(doc, w.a)} → {seatLabel(doc, w.b)}
                </span>
                <button
                  type="button"
                  className="btn btn-sm btn-link p-0"
                  onClick={() =>
                    send({ type: 'select', refs: [{ kind: 'wire', id: w.id }], additive: false })
                  }
                >
                  {t('vlab.finding.select')}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-link text-danger-emphasis p-0"
                  aria-label={t('vlab.wire.remove', {
                    name: `${seatLabel(doc, w.a)} → ${seatLabel(doc, w.b)}`,
                  })}
                  onClick={() => edit({ type: 'delete', targets: [{ kind: 'wire', id: w.id }] })}
                >
                  {t('vlab.wire.removeShort')}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

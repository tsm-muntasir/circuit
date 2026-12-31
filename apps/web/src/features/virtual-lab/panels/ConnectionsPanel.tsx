import { WIRE_COLOURS, findBreadboardModel, parseSeatLabel, seatLabel } from '@eee/lab-core';
import type {
  BenchDocument,
  BenchSolution,
  Finding,
  FindingCode,
  Net,
  SimFinding,
  SimFindingCode,
  WireColour,
} from '@eee/lab-core';
import { formatValue } from '@eee/circuit-engine';
import { useId, useState } from 'react';
import { useT } from '../../../i18n';
import type { MessageKey } from '../../../i18n';
import { WIRE_COLOUR_WORD } from '../names';
import { ERROR_KEY, useBenchStore } from '../state/benchStore';
import { useFindings } from '../state/findings';
import { DMM_MODE_NAME } from './InstrumentPanel';

export const FINDING_KEY: Record<FindingCode | SimFindingCode, MessageKey> = {
  PART_SHORTED_BY_STRIP: 'vlab.finding.shorted',
  WIRE_END_FREE: 'vlab.finding.wireFree',
  PROBE_OPEN: 'vlab.finding.probeOpen',
  WIRE_REDUNDANT: 'vlab.finding.wireRedundant',
  PART_NOT_SEATED: 'vlab.finding.notSeated',
  HOLE_CONFLICT: 'vlab.finding.conflict',
  AMMETER_IN_PARALLEL: 'vlab.finding.ammeterInParallel',
  VOLTMETER_IN_SERIES: 'vlab.finding.voltmeterInSeries',
  METER_JACK_MISMATCH: 'vlab.finding.jackMismatch',
  ENERGISED_RESISTANCE_MEASUREMENT: 'vlab.finding.energised',
  FUSE_BLOWN: 'vlab.finding.fuseBlown',
  PSU_CURRENT_LIMIT: 'vlab.finding.currentLimit',
  PSU_OUTPUT_BOUNDARY: 'vlab.finding.boundary',
  PSU_PROTECTION_TRIPPED: 'vlab.finding.tripped',
  SHORT_CIRCUIT: 'vlab.finding.short',
  LED_REVERSED: 'vlab.finding.ledReversed',
  IC_NOT_POWERED: 'vlab.finding.icNotPowered',
  IC_REVERSED: 'vlab.finding.icReversed',
  IC_SUPPLY_OUT_OF_RANGE: 'vlab.finding.icSupplyOutOfRange',
  REGULATOR_DROPOUT: 'vlab.finding.regulatorDropout',
  REGULATOR_SHUTDOWN: 'vlab.finding.regulatorShutdown',
  REGULATOR_HOT: 'vlab.finding.regulatorHot',
  LOGIC_LEVEL_UNDEFINED: 'vlab.finding.logicLevelUndefined',
  OUTPUT_CONTENTION: 'vlab.finding.outputContention',
  RATING_EXCEEDED: 'vlab.finding.ratingExceeded',
  PART_FAILED: 'vlab.finding.partFailed',
  SCOPE_GROUND_LOOP: 'vlab.finding.scopeGroundLoop',
  SCOPE_NO_GROUND: 'vlab.finding.scopeNoGround',
  SCOPE_REFUSED: 'vlab.finding.scopeRefused',
  SCOPE_LIMITED_BY_SAMPLING: 'vlab.finding.scopeLimited',
  METER_FREQUENCY_RANGE: 'vlab.finding.meterBand',
  RANGE_EXCEEDED: 'vlab.finding.rangeExceeded',
  ANALOG_REVERSED: 'vlab.finding.analogReversed',
  LCR_ENERGISED: 'vlab.finding.lcrEnergised',
  LCR_OUT_OF_RANGE: 'vlab.finding.lcrOutOfRange',
  LA_NO_GROUND: 'vlab.finding.laNoGround',
  PART_NOT_MODELLED: 'vlab.finding.notModelled',
  SOLVE_FAILED: 'vlab.finding.solveFailed',
  SOLVE_UNVERIFIED: 'vlab.finding.unverified',
  NOT_SETTLED: 'vlab.finding.notSettled',
};

/** What to do about it, for the findings that come with a remedy. */
export const FIX_KEY: Partial<Record<FindingCode | SimFindingCode, MessageKey>> = {
  AMMETER_IN_PARALLEL: 'vlab.finding.ammeterInParallel.fix',
  VOLTMETER_IN_SERIES: 'vlab.finding.voltmeterInSeries.fix',
  METER_JACK_MISMATCH: 'vlab.finding.jackMismatch.fix',
  ENERGISED_RESISTANCE_MEASUREMENT: 'vlab.finding.energised.fix',
  FUSE_BLOWN: 'vlab.finding.fuseBlown.fix',
  PSU_CURRENT_LIMIT: 'vlab.finding.currentLimit.fix',
  PSU_PROTECTION_TRIPPED: 'vlab.finding.tripped.fix',
  SHORT_CIRCUIT: 'vlab.finding.short.fix',
  LED_REVERSED: 'vlab.finding.ledReversed.fix',
  IC_NOT_POWERED: 'vlab.finding.icNotPowered.fix',
  IC_REVERSED: 'vlab.finding.icReversed.fix',
  IC_SUPPLY_OUT_OF_RANGE: 'vlab.finding.icSupplyOutOfRange.fix',
  REGULATOR_DROPOUT: 'vlab.finding.regulatorDropout.fix',
  REGULATOR_SHUTDOWN: 'vlab.finding.regulatorShutdown.fix',
  REGULATOR_HOT: 'vlab.finding.regulatorHot.fix',
  LOGIC_LEVEL_UNDEFINED: 'vlab.finding.logicLevelUndefined.fix',
  OUTPUT_CONTENTION: 'vlab.finding.outputContention.fix',
  RATING_EXCEEDED: 'vlab.finding.ratingExceeded.fix',
  PART_FAILED: 'vlab.finding.partFailed.fix',
  SCOPE_GROUND_LOOP: 'vlab.finding.scopeGroundLoop.fix',
  SCOPE_NO_GROUND: 'vlab.finding.scopeNoGround.fix',
  SCOPE_REFUSED: 'vlab.finding.scopeRefused.fix',
  RANGE_EXCEEDED: 'vlab.finding.rangeExceeded.fix',
  ANALOG_REVERSED: 'vlab.finding.analogReversed.fix',
  LCR_ENERGISED: 'vlab.finding.lcrEnergised.fix',
  LA_NO_GROUND: 'vlab.finding.laNoGround.fix',
  SOLVE_FAILED: 'vlab.finding.solveFailed.fix',
  PROBE_OPEN: 'vlab.finding.probeOpen.fix',
};

const amount = (value: unknown, unit: string): string =>
  formatValue(Number(value), unit, { digits: 3 });

/** The numbers of a finding as people write them: units and prefixes, and the words of the setting. */
export function describeFinding(
  t: ReturnType<typeof useT>,
  doc: BenchDocument,
  finding: Finding | SimFinding,
): Record<string, string | number> {
  const p = { ...finding.params };
  switch (finding.code) {
    case 'WIRE_END_FREE':
    case 'PROBE_OPEN': {
      const wire = doc.wires.find((w) => w.id === p['id']);
      p['name'] =
        wire === undefined
          ? String(p['id'])
          : `${seatLabel(doc, wire.a)} → ${seatLabel(doc, wire.b)}`;
      break;
    }
    case 'AMMETER_IN_PARALLEL':
      p['current'] = amount(p['current'], 'A');
      p['volts'] = amount(p['volts'], 'V');
      p['ohms'] = amount(p['ohms'], 'Ω');
      break;
    case 'VOLTMETER_IN_SERIES':
      p['reading'] = amount(p['reading'], 'V');
      break;
    case 'METER_JACK_MISMATCH':
      p['mode'] = t(DMM_MODE_NAME[p['mode'] as keyof typeof DMM_MODE_NAME]);
      p['jacks'] = String(p['jacks']) === '' ? t('vlab.finding.noJacks') : String(p['jacks']);
      break;
    case 'FUSE_BLOWN':
      p['rating'] = amount(p['rating'], 'A');
      break;
    case 'PSU_PROTECTION_TRIPPED':
      p['limit'] = amount(p['limit'], 'A');
      break;
    case 'SHORT_CIRCUIT':
      p['ohms'] = amount(p['ohms'], 'Ω');
      p['volts'] = amount(p['volts'], 'V');
      p['amps'] = amount(p['amps'], 'A');
      break;
    case 'PSU_CURRENT_LIMIT':
      p['limit'] = amount(p['limit'], 'A');
      p['volts'] = amount(p['volts'], 'V');
      p['setVolts'] = amount(p['setVolts'], 'V');
      break;
    case 'LED_REVERSED':
    case 'IC_NOT_POWERED':
    case 'IC_REVERSED':
    case 'IC_SUPPLY_OUT_OF_RANGE':
    case 'LOGIC_LEVEL_UNDEFINED':
      p['volts'] = amount(p['volts'], 'V');
      break;
    case 'REGULATOR_DROPOUT':
      p['vin'] = amount(p['vin'], 'V');
      p['vout'] = amount(p['vout'], 'V');
      p['nominal'] = amount(p['nominal'], 'V');
      break;
    case 'REGULATOR_SHUTDOWN':
    case 'REGULATOR_HOT':
      p['power'] = amount(p['power'], 'W');
      p['temperature'] = amount(p['temperature'], '°C');
      if (finding.code === 'REGULATOR_SHUTDOWN') p['shutdown'] = amount(p['shutdown'], '°C');
      break;
    case 'RATING_EXCEEDED': {
      const unit = p['quantity'] === 'power' ? 'W' : 'A';
      p['value'] = amount(p['value'], unit);
      p['rating'] = amount(p['rating'], unit);
      p['ratio'] = Number(p['ratio']).toFixed(1);
      break;
    }
    case 'PART_FAILED': {
      const unit = p['quantity'] === 'power' ? 'W' : 'A';
      p['detail'] =
        p['quantity'] === 'none'
          ? ''
          : t('vlab.finding.partFailed.event', {
              value: amount(p['value'], unit),
              rating: amount(p['rating'], unit),
            });
      break;
    }
    case 'SCOPE_REFUSED':
      p['cause'] = t(
        p['cause'] === 'frequency'
          ? 'vlab.scope.cause.frequency'
          : p['cause'] === 'time-constant'
            ? 'vlab.scope.cause.time-constant'
            : 'vlab.scope.cause.timebase',
      );
      break;
    case 'METER_FREQUENCY_RANGE':
      p['hz'] = amount(p['hz'], 'Hz');
      break;
    case 'LCR_OUT_OF_RANGE':
      p['ohms'] = amount(p['ohms'], 'Ω');
      p['from'] = amount(p['from'], 'Ω');
      p['to'] = amount(p['to'], 'Ω');
      break;
    case 'ANALOG_REVERSED':
      p['value'] = amount(p['value'], p['quantity'] === 'voltage' ? 'V' : 'A');
      break;
    case 'RANGE_EXCEEDED':
      p['value'] = amount(p['value'], String(p['unit']));
      p['fullScale'] = amount(p['fullScale'], String(p['unit']));
      break;
    default:
      break;
  }
  return p;
}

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

function NetLine({
  doc,
  net,
  solution,
}: {
  doc: BenchDocument;
  net: Net;
  solution: BenchSolution | null;
}) {
  const t = useT();
  const leads = [
    ...net.terminals.map(
      (x) => `${doc.parts.find((p) => p.id === x.partId)?.ref ?? x.partId}.${x.terminal}`,
    ),
    ...net.jacks.map(
      (j) =>
        `${doc.instruments.find((i) => i.id === j.instrumentId)?.ref ?? j.instrumentId}.${j.jack === 'VOHM' ? 'VΩ' : j.jack}`,
    ),
  ].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const volts = solution?.netVoltage[net.id];
  return (
    <li>
      <span className="mono">{leads.length === 0 ? t('vlab.nets.noLeads') : leads.join(', ')}</span>
      <span className="text-secondary">
        {' · '}
        {net.strips.map((s) => stripName(t, doc, s.boardId, s.strip)).join('; ')}
        {net.wires.length > 0 && ` · ${t('vlab.nets.wires', { count: net.wires.length })}`}
        {net.earth && ` · ${t('vlab.nets.earth')}`}
      </span>
      {solution?.unverifiedNets.includes(net.id) === true && (
        <span className="text-warning-emphasis"> · {t('vlab.nets.unverified')}</span>
      )}
      {volts !== undefined && (
        <span className="mono">
          {' · '}
          {solution?.references[net.id] !== undefined
            ? t('vlab.nets.reference')
            : amount(Math.abs(volts) < 1e-12 ? 0 : volts, 'V')}
        </span>
      )}
    </li>
  );
}

export function FindingLine({
  doc,
  finding,
}: {
  doc: BenchDocument;
  finding: Finding | SimFinding;
}) {
  const t = useT();
  const send = useBenchStore((s) => s.send);
  const fix = FIX_KEY[finding.code];
  return (
    <li className={finding.severity === 'warning' ? 'text-warning-emphasis' : 'text-secondary'}>
      <i
        className={`bi ${finding.severity === 'warning' ? 'bi-exclamation-triangle-fill' : 'bi-info-circle'} me-1`}
        aria-hidden="true"
      />
      <span className="visually-hidden">
        {t(finding.severity === 'warning' ? 'vlab.console.warning' : 'vlab.console.note')}:{' '}
      </span>
      {t(FINDING_KEY[finding.code], describeFinding(t, doc, finding))}
      {fix !== undefined && <> {t(fix)}</>}{' '}
      {finding.objects.length > 0 && (
        <button
          type="button"
          className="btn btn-link btn-sm p-0 align-baseline"
          onClick={() => send({ type: 'select', refs: finding.objects, additive: false })}
        >
          {t('vlab.finding.select')}
        </button>
      )}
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

  const solution = useBenchStore((s) => s.solution);
  const solvedBy = useBenchStore((s) => s.solvedBy);
  const { nets, findings, hidden } = useFindings();
  const shown = nets.nets.filter(
    (n) => n.terminals.length > 0 || n.wires.length > 0 || n.jacks.length > 0,
  );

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
          {hidden ? (
            <p className="small mb-0">{t('vlab.assess.hidden')}</p>
          ) : findings.length === 0 ? (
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
          <p className="small text-secondary mb-1" data-solved-by={solvedBy}>
            {t(solvedBy === 'worker' ? 'vlab.nets.solvedWorker' : 'vlab.nets.solvedPage')}
          </p>
          {shown.length === 0 ? (
            <p className="small mb-0">{t('vlab.nets.none')}</p>
          ) : (
            <ul className="list-unstyled small mb-0">
              {shown.map((n) => (
                <NetLine key={n.id} doc={doc} net={n} solution={solution} />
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

import {
  ANALOG_MODEL,
  ANALYZER_MODEL,
  LCR_MODEL,
  MAINS_MODEL,
  aamPanel,
  analyzerPanel,
  avmPanel,
  lcrPanel,
  mainsPanel,
  mainsPeak,
} from '@eee/lab-core';
import type { AnalogDisplay, AnalyzerDisplay, LcrDisplay, PlacedInstrument } from '@eee/lab-core';
import { formatValue } from '@eee/circuit-engine';
import { useId } from 'react';
import { useT } from '../../../i18n';
import type { MessageKey } from '../../../i18n';
import { clearAnalyzerStates, useBenchStore } from '../state/benchStore';
import { AnalyzerScreen } from './AnalyzerScreen';
import { NumberField } from './fields';
import { useSet } from './instrumentSet';

/*
 * The controls and the readouts of the instruments of Phase 5: the analog voltmeter and ammeter, the LCR meter and the
 * logic analyzer. Every setting is a control the keyboard reaches, and every reading is text, read from the solution of the
 * bench and never worked out here, so the instruments can be used without seeing the drawing of their fronts.
 */

function Readout({ lines }: { lines: string[] }) {
  const solving = useBenchStore((s) => s.solving);
  return (
    <div className="vlab-readout mono mb-2" role="status" aria-live="polite" aria-busy={solving}>
      {lines.map((line, i) => (
        <div key={i} className={i === 0 ? 'vlab-readout__value' : 'small'}>
          {line}
        </div>
      ))}
    </div>
  );
}

function Select({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="mb-2">
      <label className="form-label small" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        className="form-select form-select-sm"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Analog meters

export function AnalogControls({ instrument }: { instrument: PlacedInstrument }) {
  const t = useT();
  const set = useSet(instrument);
  const voltage = instrument.type === 'avm';
  const panel = voltage ? avmPanel(instrument) : aamPanel(instrument);
  const unit = voltage ? 'V' : 'A';
  const display = useBenchStore((s) => s.solution?.displays[instrument.id]) as
    AnalogDisplay | undefined;

  const lines: string[] = [];
  if (display === undefined || display.state === 'idle') lines.push(t('vlab.analog.idle'));
  else {
    lines.push(display.text);
    lines.push(
      t('vlab.analog.scale', {
        range: formatValue(display.range, unit, { digits: 3 }),
        pointer: Math.round(display.pointer * 100),
      }),
    );
    lines.push(
      voltage
        ? t('vlab.analog.input', { ohms: formatValue(display.ohms, 'Ω', { digits: 3 }) })
        : t('vlab.analog.shunt', { ohms: formatValue(display.ohms, 'Ω', { digits: 3 }) }),
    );
    if (display.burden !== undefined)
      lines.push(
        t('vlab.analog.burden', { volts: formatValue(display.burden, 'V', { digits: 3 }) }),
      );
    if (display.loadingPercent !== undefined && display.unloaded !== undefined)
      lines.push(
        t('vlab.analog.loading', {
          unloaded: formatValue(display.unloaded, 'V', { digits: 4 }),
          percent: display.loadingPercent.toFixed(2),
        }),
      );
    if (display.reversed) lines.push(t('vlab.analog.reversed'));
    if (display.overRange) lines.push(t('vlab.analog.overRange'));
    lines.push(
      t(display.accuracyApplied ? 'vlab.analog.classApplied' : 'vlab.analog.class', {
        class: ANALOG_MODEL.classPercent,
        error: formatValue(display.error, unit, { digits: 2 }),
      }),
    );
    if (display.unverified) lines.push(t('vlab.sim.unverified'));
  }

  return (
    <div className="vlab-instrument mb-2">
      <Select
        label={t('vlab.param.range')}
        value={String(panel.range)}
        options={(voltage ? ANALOG_MODEL.voltRanges : ANALOG_MODEL.ampRanges).map((range) => ({
          value: String(range),
          label: formatValue(range, unit, { digits: 3 }),
        }))}
        onChange={(v) => set('range', v)}
      />
      {voltage && (
        <Select
          label={t('vlab.param.sensitivity')}
          value={
            Object.entries(ANALOG_MODEL.sensitivity).find(
              ([, ohms]) => ohms === panel.sensitivity,
            )?.[0] ?? '20k'
          }
          options={Object.entries(ANALOG_MODEL.sensitivity).map(([key, ohms]) => ({
            value: key,
            label: t('vlab.analog.perVolt', { ohms: formatValue(ohms, 'Ω', { digits: 3 }) }),
          }))}
          onChange={(v) => set('sensitivity', v)}
        />
      )}
      <Readout lines={lines} />
      <p className="small text-secondary mb-2">
        {t(voltage ? 'vlab.analog.noteVoltmeter' : 'vlab.analog.noteAmmeter')}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// LCR meter

const LCR_STATE_KEY = {
  idle: 'vlab.lcr.idle',
  open: 'vlab.lcr.open',
  short: 'vlab.lcr.short',
  energised: 'vlab.lcr.energised',
  failed: 'vlab.lcr.failed',
} as const satisfies Record<string, MessageKey>;

const LCR_FUNCTION_KEY = {
  auto: 'vlab.lcr.fn.auto',
  L: 'vlab.lcr.fn.L',
  C: 'vlab.lcr.fn.C',
  R: 'vlab.lcr.fn.R',
} as const satisfies Record<string, MessageKey>;

export function LcrControls({ instrument }: { instrument: PlacedInstrument }) {
  const t = useT();
  const set = useSet(instrument);
  const panel = lcrPanel(instrument);
  const display = useBenchStore((s) => s.solution?.displays[instrument.id]) as
    LcrDisplay | undefined;

  const lines: string[] = [];
  if (display === undefined) lines.push(t('vlab.lcr.idle'));
  else if (display.state !== 'ok') lines.push(t(LCR_STATE_KEY[display.state]));
  else {
    lines.push(
      t(LCR_FUNCTION_KEY[display.function], {}) + ' ' + display.text,
      t('vlab.lcr.impedance', {
        z: formatValue(display.impedance ?? 0, 'Ω', { digits: 4 }),
        phase: (display.phase ?? 0).toFixed(2),
      }),
    );
    if (display.dissipation !== undefined)
      lines.push(t('vlab.lcr.dissipation', { d: display.dissipation.toPrecision(4) }));
    if (display.quality !== undefined)
      lines.push(t('vlab.lcr.quality', { q: display.quality.toPrecision(4) }));
    lines.push(
      t('vlab.lcr.range', { ohms: formatValue(display.rangeOhms, 'Ω', { digits: 3 }) }),
      t(display.inBand ? 'vlab.lcr.accurate' : 'vlab.lcr.approximate', {
        percent: display.accuracyPercent,
        from: formatValue(LCR_MODEL.accurateFrom, 'Ω', { digits: 3 }),
        to: formatValue(LCR_MODEL.accurateTo, 'Ω', { digits: 3 }),
      }),
    );
    if (display.accuracyApplied) lines.push(t('vlab.lcr.accuracyApplied'));
    if (display.unverified) lines.push(t('vlab.sim.unverified'));
  }

  return (
    <div className="vlab-instrument mb-2">
      <Select
        label={t('vlab.param.frequency')}
        value={String(panel.frequency)}
        options={LCR_MODEL.frequencies.map((hz) => ({
          value: String(hz),
          label: formatValue(hz, 'Hz', { digits: 3 }),
        }))}
        onChange={(v) => set('frequency', v)}
      />
      <Select
        label={t('vlab.param.lcrFunction')}
        value={panel.function}
        options={(Object.keys(LCR_FUNCTION_KEY) as (keyof typeof LCR_FUNCTION_KEY)[]).map((fn) => ({
          value: fn,
          label: t(LCR_FUNCTION_KEY[fn]),
        }))}
        onChange={(v) => set('function', v)}
      />
      <Select
        label={t('vlab.param.circuit')}
        value={panel.circuit}
        options={[
          { value: 'series', label: t('vlab.lcr.series') },
          { value: 'parallel', label: t('vlab.lcr.parallel') },
        ]}
        onChange={(v) => set('circuit', v)}
      />
      <Readout lines={lines} />
      <p className="small text-secondary mb-2">{t('vlab.lcr.note')}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Logic analyzer

export function AnalyzerControls({ instrument }: { instrument: PlacedInstrument }) {
  const t = useT();
  const set = useSet(instrument);
  const panel = analyzerPanel(instrument);
  const display = useBenchStore((s) => s.solution?.displays[instrument.id]) as
    AnalyzerDisplay | undefined;
  const timing = panel.mode === 'timing';

  const lines: string[] = [];
  if (display === undefined || display.state === 'idle') lines.push(t('vlab.la.idle'));
  else if (display.state === 'no-ground') lines.push(t('vlab.la.noGround'));
  else if (display.state === 'refused')
    lines.push(
      t('vlab.la.refused', { steps: display.refusal?.steps ?? 0, max: display.refusal?.max ?? 0 }),
    );
  else if (display.state === 'failed') lines.push(display.message ?? t('vlab.la.failed'));
  else {
    lines.push(t('vlab.la.word', { word: display.word }));
    if (display.value !== undefined)
      lines.push(
        t('vlab.la.value', {
          decimal: display.value,
          hex: display.value.toString(16).toUpperCase(),
        }),
      );
    for (const c of display.channels.filter((x) => x.connected)) {
      const volts =
        c.volts === null ? t('vlab.la.noReading') : formatValue(c.volts, 'V', { digits: 3 });
      let line = t('vlab.la.channel', { n: c.index, level: c.level, volts });
      if (timing && c.frequency !== undefined && c.period !== undefined && c.duty !== undefined)
        line += ` ${t('vlab.la.measured', {
          frequency: formatValue(c.frequency, 'Hz', { digits: 4 }),
          period: formatValue(c.period, 's', { digits: 4 }),
          duty: c.duty.toFixed(1),
        })}`;
      lines.push(line);
    }
    if (timing && panel.trigChannel !== null)
      lines.push(t(display.triggered ? 'vlab.la.triggered' : 'vlab.la.notTriggered'));
    if (timing && !display.verified) lines.push(t('vlab.sim.unverified'));
  }
  const history = display?.history ?? [];

  return (
    <div className="vlab-instrument mb-2">
      {timing && <AnalyzerScreen display={display} />}
      <div className="mb-2">
        <button
          type="button"
          className={`btn btn-sm ${panel.run ? 'btn-outline-secondary' : 'btn-warning'}`}
          aria-pressed={!panel.run}
          onClick={() => set('run', !panel.run)}
        >
          {t(panel.run ? 'vlab.la.stop' : 'vlab.la.run')}
        </button>
      </div>
      <Select
        label={t('vlab.la.mode')}
        value={panel.mode}
        options={[
          { value: 'timing', label: t('vlab.la.mode.timing') },
          { value: 'state', label: t('vlab.la.mode.state') },
        ]}
        onChange={(v) => set('mode', v)}
      />
      {timing && (
        <>
          <NumberField
            label={t('vlab.scope.timeDiv')}
            unit="s"
            value={panel.timeDiv}
            onCommit={(v) => set('timeDiv', v)}
          />
          <Select
            label={t('vlab.param.trigChannel')}
            value={panel.trigChannel === null ? 'off' : String(panel.trigChannel)}
            options={[
              { value: 'off', label: t('vlab.la.trigOff') },
              ...Array.from({ length: ANALYZER_MODEL.channels }, (_, i) => ({
                value: String(i),
                label: t('vlab.la.input', { n: i }),
              })),
            ]}
            onChange={(v) => set('trigChannel', v)}
          />
          <Select
            label={t('vlab.scope.trigSlope')}
            value={panel.trigSlope}
            options={[
              { value: 'rising', label: t('vlab.scope.trigSlope.rising') },
              { value: 'falling', label: t('vlab.scope.trigSlope.falling') },
            ]}
            onChange={(v) => set('trigSlope', v)}
          />
        </>
      )}
      <NumberField
        label={t('vlab.param.lowThreshold')}
        unit="V"
        value={panel.low}
        onCommit={(v) => set('lowThreshold', v)}
      />
      <NumberField
        label={t('vlab.param.highThreshold')}
        unit="V"
        value={panel.high}
        onCommit={(v) => set('highThreshold', v)}
      />
      <Readout lines={lines} />
      {!timing && (
        <div className="mb-2">
          <h3 className="h6 mb-1">{t('vlab.la.history')}</h3>
          {history.length === 0 ? (
            <p className="small text-secondary mb-1">{t('vlab.la.historyEmpty')}</p>
          ) : (
            <ol className="small mono mb-1" data-testid="analyzer-history">
              {history.map((word, i) => (
                <li key={i}>{word}</li>
              ))}
            </ol>
          )}
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary"
            onClick={() => clearAnalyzerStates(instrument.id)}
          >
            {t('vlab.la.clear')}
          </button>
        </div>
      )}
      <p className="small text-secondary mb-2">
        {t(timing ? 'vlab.la.noteTiming' : 'vlab.la.noteState')}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Mains supply

export function MainsControls({ instrument }: { instrument: PlacedInstrument }) {
  const t = useT();
  const set = useSet(instrument);
  const panel = mainsPanel(instrument);
  return (
    <div className="vlab-instrument mb-2">
      <div className="mb-2">
        <button
          type="button"
          className={`btn btn-sm ${panel.output ? 'btn-danger' : 'btn-outline-secondary'}`}
          aria-pressed={panel.output}
          onClick={() => set('output', !panel.output)}
        >
          {t(panel.output ? 'vlab.mains.outputOn' : 'vlab.mains.outputOff')}
        </button>
      </div>
      <Select
        label={t('vlab.param.voltage')}
        value={String(panel.voltage)}
        options={MAINS_MODEL.voltages.map((v) => ({
          value: String(v),
          label: formatValue(v, 'V', { digits: 3 }),
        }))}
        onChange={(v) => set('voltage', v)}
      />
      <Select
        label={t('vlab.param.frequency')}
        value={String(panel.frequency)}
        options={MAINS_MODEL.frequencies.map((hz) => ({
          value: String(hz),
          label: formatValue(hz, 'Hz', { digits: 3 }),
        }))}
        onChange={(v) => set('frequency', v)}
      />
      <Readout
        lines={[
          t(panel.output ? 'vlab.mains.on' : 'vlab.mains.off', {
            volts: formatValue(panel.voltage, 'V', { digits: 3 }),
            frequency: formatValue(panel.frequency, 'Hz', { digits: 3 }),
            peak: formatValue(mainsPeak(panel), 'V', { digits: 4 }),
          }),
        ]}
      />
      <p className="small text-secondary mb-2">{t('vlab.mains.note')}</p>
    </div>
  );
}

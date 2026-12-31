import { DMM_MODES, dmmPanel, psuPanel, rangesOf } from '@eee/lab-core';
import type { DmmDisplay, DmmMode, PlacedInstrument, PsuDisplay, Range } from '@eee/lab-core';
import { formatValue } from '@eee/circuit-engine';
import { useId } from 'react';
import { useT } from '../../../i18n';
import type { MessageKey } from '../../../i18n';
import { useBenchStore } from '../state/benchStore';
import { NumberField } from './fields';
import { FgenControls } from './FgenControls';
import { useSet } from './instrumentSet';
import { AnalogControls, AnalyzerControls, LcrControls, MainsControls } from './MeterControls';
import { ScopeControls } from './ScopeControls';

/*
 * The controls and the readout of the bench supply and the multimeter, in the properties panel. Every setting is a
 * control that the keyboard reaches, and the readout is text, so the instruments can be used without seeing the drawing
 * of their fronts. The readout is read from the solution of the bench, never worked out here.
 */

export const DMM_MODE_NAME: Record<DmmMode, MessageKey> = {
  off: 'vlab.dmm.mode.off',
  vdc: 'vlab.dmm.mode.vdc',
  vac: 'vlab.dmm.mode.vac',
  madc: 'vlab.dmm.mode.madc',
  maac: 'vlab.dmm.mode.maac',
  adc: 'vlab.dmm.mode.adc',
  aac: 'vlab.dmm.mode.aac',
  ohm: 'vlab.dmm.mode.ohm',
  cont: 'vlab.dmm.mode.cont',
  diode: 'vlab.dmm.mode.diode',
};

/** A range as it is printed beside the selector: 400 mV, 4 V, 40 mA, 4 kΩ. */
export function rangeName(mode: DmmMode, range: Range): string {
  const unit =
    mode === 'vdc' || mode === 'vac' || mode === 'diode'
      ? 'V'
      : mode === 'ohm' || mode === 'cont'
        ? 'Ω'
        : 'A';
  return formatValue(range.fullScale, unit, { digits: 3 });
}

function Readout({ children }: { children: string }) {
  const solving = useBenchStore((s) => s.solving);
  return (
    <p className="vlab-readout mono mb-2" role="status" aria-live="polite" aria-busy={solving}>
      {children}
    </p>
  );
}

function PsuControls({ instrument }: { instrument: PlacedInstrument }) {
  const t = useT();
  const set = useSet(instrument);
  const panel = psuPanel(instrument);
  const display = useBenchStore((s) => s.solution?.displays[instrument.id]) as
    PsuDisplay | undefined;
  const id = useId();

  let line: string;
  if (!panel.power) line = t('vlab.psu.off');
  else if (display?.tripped === true) line = t('vlab.psu.tripped');
  else if (display === undefined) line = '';
  else if (display.failed) line = t('vlab.psu.failed');
  else if (display.mode === 'off')
    line = t('vlab.psu.standby', { volts: display.voltsText, amps: panel.currentLimit });
  else
    line = t(display.mode === 'CC' ? 'vlab.psu.cc' : 'vlab.psu.cv', {
      volts: display.voltsText,
      amps: display.ampsText,
    });
  if (display?.unverified === true) line = `${line} ${t('vlab.sim.unverified')}`;

  return (
    <div className="vlab-instrument mb-2">
      <div className="form-check form-switch mb-2">
        <input
          id={`${id}-power`}
          type="checkbox"
          role="switch"
          className="form-check-input"
          checked={panel.power}
          onChange={(event) => set('power', event.target.checked)}
        />
        <label className="form-check-label" htmlFor={`${id}-power`}>
          {t('vlab.psu.power')}
        </label>
      </div>
      <div className="mb-2">
        <button
          type="button"
          className={`btn btn-sm ${panel.output ? 'btn-danger' : 'btn-outline-secondary'}`}
          aria-pressed={panel.output}
          onClick={() => {
            // Pressing the button again after a trip is the way to try the output once more.
            if (panel.tripped) set('tripped', false);
            set('output', !panel.output);
          }}
        >
          {panel.output ? t('vlab.psu.outputOn') : t('vlab.psu.outputOff')}
        </button>
      </div>
      <div className="form-check mb-2">
        <input
          id={`${id}-protect`}
          type="checkbox"
          className="form-check-input"
          checked={panel.protect}
          onChange={(event) => set('protect', event.target.checked)}
        />
        <label className="form-check-label" htmlFor={`${id}-protect`}>
          {t('vlab.psu.protect')}
        </label>
      </div>
      <NumberField
        label={t('vlab.param.voltage')}
        unit="V"
        value={panel.voltage}
        onCommit={(v) => set('voltage', roundTo(v, 0.01))}
      />
      <NumberField
        label={t('vlab.param.currentLimit')}
        unit="A"
        value={panel.currentLimit}
        onCommit={(v) => set('currentLimit', roundTo(v, 0.001))}
      />
      <Readout>{line}</Readout>
    </div>
  );
}

/** Settings come in the steps of the knobs: 10 mV and 1 mA. */
const roundTo = (value: number, step: number): number =>
  Number((Math.round(value / step) * step).toFixed(6));

const REASON_KEY = {
  'jack-mismatch': 'vlab.dmm.reason.jack',
  energised: 'vlab.dmm.reason.energised',
  failed: 'vlab.dmm.reason.failed',
} as const;

function DmmControls({ instrument }: { instrument: PlacedInstrument }) {
  const t = useT();
  const set = useSet(instrument);
  const panel = dmmPanel(instrument);
  const display = useBenchStore((s) => s.solution?.displays[instrument.id]) as
    DmmDisplay | undefined;
  const id = useId();
  const ranges = rangesOf(panel.mode);
  const solving = useBenchStore((s) => s.solving);

  const lines: string[] = [];
  if (display === undefined || display.state === 'off') lines.push(t('vlab.dmm.off'));
  else if (display.state === 'ok') {
    lines.push(
      `${display.text} ${display.unit}`,
      display.auto
        ? t('vlab.dmm.rangeAuto', { range: rangeNameAt(panel.mode, display.rangeIndex) })
        : t('vlab.dmm.rangeFixed', { range: rangeNameAt(panel.mode, display.rangeIndex) }),
    );
    if (display.burden !== undefined)
      lines.push(t('vlab.dmm.burden', { volts: formatValue(display.burden, 'V', { digits: 3 }) }));
    if (display.testVolts !== undefined && display.testCurrent !== undefined)
      lines.push(
        t('vlab.dmm.test', {
          current: formatValue(display.testCurrent, 'A', { digits: 3 }),
          volts: formatValue(display.testVolts, 'V', { digits: 3 }),
        }),
      );
    if (display.beep) lines.push(t('vlab.dmm.beep'));
    if (display.method === 'phasor')
      lines.push(
        t('vlab.dmm.method.phasor', {
          frequency: formatValue(display.frequency ?? 0, 'Hz', { digits: 4 }),
        }),
      );
    else if (display.method === 'transient') lines.push(t('vlab.dmm.method.transient'));
    else if (display.method === 'none') lines.push(t('vlab.dmm.method.none'));
    if (display.outOfBand === true) lines.push(t('vlab.dmm.outOfBand'));
  } else if (display.state === 'overload') lines.push(t('vlab.dmm.overload'));
  else lines.push(`---- ${t(REASON_KEY[display.reason ?? 'failed'])}`);
  if (display !== undefined && display.state !== 'off' && panel.mode !== 'cont')
    lines.push(
      panel.mode === 'vac' || panel.mode === 'maac' || panel.mode === 'aac'
        ? display.accuracyApplied
          ? t('vlab.dmm.accuracyAcApplied')
          : t('vlab.dmm.accuracyAc')
        : display.accuracyApplied
          ? t('vlab.dmm.accuracyApplied')
          : t('vlab.dmm.accuracy'),
    );
  if (display?.unverified === true) lines.push(t('vlab.sim.unverified'));

  return (
    <div className="vlab-instrument mb-2">
      <div className="mb-2">
        <label className="form-label small" htmlFor={`${id}-mode`}>
          {t('vlab.param.mode')}
        </label>
        <select
          id={`${id}-mode`}
          className="form-select form-select-sm"
          value={panel.mode}
          onChange={(event) => {
            // A range belongs to a function: choosing another function goes back to auto.
            if (panel.range !== 'auto') set('range', 'auto');
            set('mode', event.target.value);
          }}
        >
          {DMM_MODES.map((mode) => (
            <option key={mode} value={mode}>
              {t(DMM_MODE_NAME[mode])}
            </option>
          ))}
        </select>
      </div>
      {ranges.length > 1 && (
        <div className="mb-2">
          <label className="form-label small" htmlFor={`${id}-range`}>
            {t('vlab.param.range')}
          </label>
          <select
            id={`${id}-range`}
            className="form-select form-select-sm"
            value={panel.range === 'auto' ? 'auto' : String(panel.range)}
            onChange={(event) => set('range', event.target.value)}
          >
            <option value="auto">{t('vlab.dmm.auto')}</option>
            {ranges.map((range, i) => (
              <option key={range.fullScale} value={String(i)}>
                {rangeName(panel.mode, range)}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="vlab-readout mono mb-2" role="status" aria-live="polite" aria-busy={solving}>
        {lines.map((line, i) => (
          <div key={i} className={i === 0 ? 'vlab-readout__value' : 'small'}>
            {line}
          </div>
        ))}
      </div>
      {(['fuseMa', 'fuseA'] as const).map((fuse) =>
        panel[fuse] === 'blown' ? (
          <div key={fuse} className="alert alert-warning py-2 small mb-2" role="alert">
            {t(fuse === 'fuseMa' ? 'vlab.dmm.fuseBlownMa' : 'vlab.dmm.fuseBlownA')}{' '}
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary"
              onClick={() => set(fuse, 'ok')}
            >
              {t('vlab.dmm.replaceFuse')}
            </button>
          </div>
        ) : null,
      )}
    </div>
  );
}

function rangeNameAt(mode: DmmMode, index: number): string {
  const range = rangesOf(mode)[index];
  return range === undefined ? '' : rangeName(mode, range);
}

export function InstrumentPanel({ instrument }: { instrument: PlacedInstrument }) {
  switch (instrument.type) {
    case 'psu':
      return <PsuControls instrument={instrument} />;
    case 'scope':
      return <ScopeControls instrument={instrument} />;
    case 'fgen':
      return <FgenControls instrument={instrument} />;
    case 'avm':
    case 'aam':
      return <AnalogControls instrument={instrument} />;
    case 'lcr':
      return <LcrControls instrument={instrument} />;
    case 'la':
      return <AnalyzerControls instrument={instrument} />;
    case 'mains':
      return <MainsControls instrument={instrument} />;
    default:
      return <DmmControls instrument={instrument} />;
  }
}

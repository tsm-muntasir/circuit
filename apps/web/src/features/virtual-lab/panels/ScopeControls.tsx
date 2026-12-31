import { SCOPE_SCALES, SCOPE_TIMEBASES, autoset, scopePanel } from '@eee/lab-core';
import type { PlacedInstrument, ScopeChannelDisplay, ScopeDisplay } from '@eee/lab-core';
import { formatValue } from '@eee/circuit-engine';
import { useId } from 'react';
import { useT } from '../../../i18n';
import type { MessageKey } from '../../../i18n';
import { useBenchStore } from '../state/benchStore';
import { NumberField } from './fields';
import { useSet } from './instrumentSet';
import { ScopeScreen, TRACE_COLOUR } from './ScopeScreen';

/*
 * The oscilloscope: its screen, the knobs as form controls (a list of the positions of each knob, in 1-2-5 steps), run
 * and stop, autoset, and the measurements and cursors as text. Every number is read from the solved record.
 */

const COUPLING_NAME = {
  dc: 'vlab.scope.coupling.dc',
  ac: 'vlab.scope.coupling.ac',
  gnd: 'vlab.scope.coupling.gnd',
} as const satisfies Record<string, MessageKey>;

const PROBE_NAME = {
  '1x': 'vlab.scope.probe.1x',
  '10x': 'vlab.scope.probe.10x',
} as const satisfies Record<string, MessageKey>;

const SLOPE_NAME = {
  rising: 'vlab.scope.trigSlope.rising',
  falling: 'vlab.scope.trigSlope.falling',
} as const satisfies Record<string, MessageKey>;

const MODE_NAME = {
  auto: 'vlab.scope.trigMode.auto',
  normal: 'vlab.scope.trigMode.normal',
  single: 'vlab.scope.trigMode.single',
} as const satisfies Record<string, MessageKey>;

const PERSISTENCE_NAME = {
  off: 'vlab.scope.persistence.off',
  short: 'vlab.scope.persistence.short',
  long: 'vlab.scope.persistence.long',
} as const satisfies Record<string, MessageKey>;

const STARTUP_NAME = {
  steady: 'vlab.scope.startup.steady',
  'switch-on': 'vlab.scope.startup.switchOn',
} as const satisfies Record<string, MessageKey>;

const CAUSE_NAME = {
  timebase: 'vlab.scope.cause.timebase',
  frequency: 'vlab.scope.cause.frequency',
  'time-constant': 'vlab.scope.cause.time-constant',
} as const satisfies Record<string, MessageKey>;

/** A list of the positions of a knob, with the value it has now among them even when a file put it between two. */
function StepSelect({
  label,
  value,
  list,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  list: readonly number[];
  unit: string;
  onChange: (value: number) => void;
}) {
  const id = useId();
  const values = list.includes(value) ? list : [...list, value].sort((a, b) => a - b);
  return (
    <div className="mb-2">
      <label className="form-label small" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        className="form-select form-select-sm"
        value={String(value)}
        onChange={(event) => onChange(Number(event.target.value))}
      >
        {values.map((v) => (
          <option key={v} value={String(v)}>
            {formatValue(v, unit, { digits: 3 })}
          </option>
        ))}
      </select>
    </div>
  );
}

function Choice<K extends string>({
  label,
  value,
  names,
  onChange,
}: {
  label: string;
  value: K;
  names: Record<K, MessageKey>;
  onChange: (value: K) => void;
}) {
  const t = useT();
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
        onChange={(event) => onChange(event.target.value as K)}
      >
        {(Object.keys(names) as K[]).map((key) => (
          <option key={key} value={key}>
            {t(names[key])}
          </option>
        ))}
      </select>
    </div>
  );
}

/** The colour of a trace, as a dot beside its name. The name is the text, so the colour is not what tells them apart. */
function Swatch({ n }: { n: number }) {
  return (
    <span
      aria-hidden="true"
      className="d-inline-block rounded-circle me-1"
      style={{ width: 10, height: 10, background: TRACE_COLOUR[n - 1] }}
    />
  );
}

function Measurements({ channel, n }: { channel: ScopeChannelDisplay; n: number }) {
  const t = useT();
  const m = channel.measurements;
  if (!channel.on || !channel.connected || m === undefined) return null;
  const rows: [MessageKey, string | undefined][] = [
    ['vlab.scope.m.max', formatValue(m.max, 'V', { digits: 4 })],
    ['vlab.scope.m.min', formatValue(m.min, 'V', { digits: 4 })],
    ['vlab.scope.m.peak', formatValue(m.peak, 'V', { digits: 4 })],
    ['vlab.scope.m.vpp', formatValue(m.vpp, 'V', { digits: 4 })],
    [
      'vlab.scope.m.mean',
      m.mean === undefined ? undefined : formatValue(m.mean, 'V', { digits: 4 }),
    ],
    ['vlab.scope.m.rms', m.rms === undefined ? undefined : formatValue(m.rms, 'V', { digits: 4 })],
    [
      'vlab.scope.m.frequency',
      m.frequency === undefined ? undefined : formatValue(m.frequency, 'Hz', { digits: 4 }),
    ],
    [
      'vlab.scope.m.period',
      m.period === undefined ? undefined : formatValue(m.period, 's', { digits: 4 }),
    ],
    ['vlab.scope.m.duty', m.duty === undefined ? undefined : `${m.duty.toFixed(1)} %`],
    [
      'vlab.scope.m.rise',
      m.riseTime === undefined ? undefined : formatValue(m.riseTime, 's', { digits: 4 }),
    ],
    [
      'vlab.scope.m.fall',
      m.fallTime === undefined ? undefined : formatValue(m.fallTime, 's', { digits: 4 }),
    ],
  ];
  return (
    <div className="mb-2">
      <h3 className="h6 mb-1">
        <Swatch n={n} />
        {t('vlab.scope.measurements', { n })}
      </h3>
      <table className="table table-sm small mono mb-1">
        <tbody>
          {rows
            .filter(([, value]) => value !== undefined)
            .map(([key, value]) => (
              <tr key={key}>
                <th scope="row" className="fw-normal">
                  {t(key)}
                </th>
                <td className="text-end">{value}</td>
              </tr>
            ))}
        </tbody>
      </table>
      {m.needsFullPeriod && (
        <p className="small text-secondary mb-0">{t('vlab.scope.m.needsPeriod')}</p>
      )}
    </div>
  );
}

export function ScopeControls({ instrument }: { instrument: PlacedInstrument }) {
  const t = useT();
  const set = useSet(instrument);
  const panel = scopePanel(instrument);
  const display = useBenchStore((s) => s.solution?.displays[instrument.id]) as
    ScopeDisplay | undefined;
  const id = useId();

  const lines: string[] = [];
  if (display !== undefined) {
    if (display.state === 'idle') lines.push(t('vlab.scope.idle'));
    else if (display.state === 'refused' && display.refusal !== undefined)
      lines.push(
        t('vlab.scope.refused', {
          cause: t(CAUSE_NAME[display.refusal.cause]),
          steps: display.refusal.steps,
          max: display.refusal.max,
        }),
      );
    else if (display.state === 'failed')
      lines.push(t('vlab.scope.failed', { message: display.message ?? '' }));
    else {
      if (!display.triggered) lines.push(t('vlab.scope.noTrigger'));
      else if (!display.fullPretrigger) lines.push(t('vlab.scope.beforeSwitchOn'));
      if (display.grid !== undefined) {
        lines.push(
          t('vlab.scope.grid', {
            steps: display.grid.steps,
            step: formatValue(display.grid.step, 's', { digits: 3 }),
          }),
        );
        if (display.grid.limitedBySampling) lines.push(t('vlab.scope.limited'));
      }
      if (!display.verified) lines.push(t('vlab.scope.unverified'));
    }
    if (!panel.run) lines.push(t('vlab.scope.held'));
    else if (panel.trigMode !== 'auto' && display.state === 'ok' && !display.triggered)
      lines.push(t('vlab.scope.waiting'));
    display.channels.forEach((c, i) => {
      if (!c.on) lines.push(t('vlab.scope.channelOff', { n: i + 1 }));
      else if (!c.connected) lines.push(t('vlab.scope.channelOpen', { n: i + 1 }));
    });
  }

  const cursors = display?.cursors;
  const cursorLines: string[] = [];
  if (cursors !== undefined) {
    const volts = (v: number | null): string =>
      v === null ? '—' : formatValue(v, 'V', { digits: 4 });
    cursorLines.push(
      t('vlab.scope.cursorReadout', {
        ta: formatValue(cursors.a.time, 's', { digits: 4 }),
        va: volts(cursors.a.volts),
        tb: formatValue(cursors.b.time, 's', { digits: 4 }),
        vb: volts(cursors.b.volts),
        dt: formatValue(cursors.deltaTime, 's', { digits: 4 }),
        dv: cursors.deltaVolts === null ? '—' : formatValue(cursors.deltaVolts, 'V', { digits: 4 }),
      }),
    );
    if (cursors.frequency !== null)
      cursorLines.push(
        t('vlab.scope.cursorFrequency', {
          dt: formatValue(Math.abs(cursors.deltaTime), 's', { digits: 4 }),
          frequency: formatValue(cursors.frequency, 'Hz', { digits: 4 }),
        }),
      );
  }

  return (
    <div className="vlab-instrument mb-2">
      <ScopeScreen display={display} panel={panel} />
      <div className="vlab-readout mono mb-2" role="status" aria-live="polite">
        {lines.map((line, i) => (
          <div key={i} className="small">
            {line}
          </div>
        ))}
      </div>
      <div className="d-flex flex-wrap gap-2 mb-2">
        <button
          type="button"
          className={`btn btn-sm ${panel.run ? 'btn-outline-secondary' : 'btn-warning'}`}
          aria-pressed={!panel.run}
          onClick={() => set('run', !panel.run)}
        >
          {panel.run ? t('vlab.scope.stop') : t('vlab.scope.run')}
        </button>
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary"
          disabled={display === undefined}
          onClick={() => {
            if (display === undefined) return;
            for (const [key, value] of Object.entries(autoset(display, panel))) set(key, value);
          }}
        >
          {t('vlab.scope.autoset')}
        </button>
      </div>

      {display?.channels.map((channel, i) => (
        <Measurements key={channel.key} channel={channel} n={i + 1} />
      ))}
      {display?.phase !== undefined && (
        <p className="small mono mb-2">
          {t('vlab.scope.phase', { phase: `${display.phase.toFixed(1)}°` })}
        </p>
      )}
      {cursorLines.map((line, i) => (
        <p key={i} className="small mono mb-1">
          {line}
        </p>
      ))}

      <StepSelect
        label={t('vlab.scope.timeDiv')}
        value={panel.timeDiv}
        list={SCOPE_TIMEBASES}
        unit="s"
        onChange={(v) => set('timeDiv', v)}
      />
      <NumberField
        label={t('vlab.scope.hPosition')}
        unit=""
        value={panel.hPosition}
        onCommit={(v) => set('hPosition', v)}
      />
      {([1, 2] as const).map((n) => {
        const channel = panel.channels[n - 1]!;
        const key = `ch${n}`;
        return (
          <fieldset key={n} className="border rounded p-2 mb-2">
            <legend className="h6 float-none w-auto px-1">
              <Swatch n={n} />
              {t('vlab.scope.channel', { n })}
            </legend>
            <div className="form-check mb-2">
              <input
                id={`${id}-${key}-on`}
                type="checkbox"
                className="form-check-input"
                checked={channel.on}
                onChange={(event) => set(`${key}On`, event.target.checked)}
              />
              <label className="form-check-label" htmlFor={`${id}-${key}-on`}>
                {t('vlab.scope.on')}
              </label>
            </div>
            <StepSelect
              label={t('vlab.scope.scale')}
              value={channel.scale}
              list={SCOPE_SCALES}
              unit="V"
              onChange={(v) => set(`${key}Scale`, v)}
            />
            <NumberField
              label={t('vlab.scope.position')}
              unit=""
              value={channel.position}
              onCommit={(v) => set(`${key}Position`, v)}
            />
            <Choice
              label={t('vlab.scope.coupling')}
              value={channel.coupling}
              names={COUPLING_NAME}
              onChange={(v) => set(`${key}Coupling`, v)}
            />
            <Choice
              label={t('vlab.scope.probe')}
              value={channel.probe}
              names={PROBE_NAME}
              onChange={(v) => set(`${key}Probe`, v)}
            />
          </fieldset>
        );
      })}

      <fieldset className="border rounded p-2 mb-2">
        <legend className="h6 float-none w-auto px-1">{t('vlab.scope.trigger')}</legend>
        <Choice
          label={t('vlab.scope.trigMode')}
          value={panel.trigMode}
          names={MODE_NAME}
          onChange={(v) => set('trigMode', v)}
        />
        <div className="mb-2">
          <label className="form-label small" htmlFor={`${id}-source`}>
            {t('vlab.scope.trigSource')}
          </label>
          <select
            id={`${id}-source`}
            className="form-select form-select-sm"
            value={panel.trigSource}
            onChange={(event) => set('trigSource', event.target.value)}
          >
            <option value="ch1">{t('vlab.scope.channel', { n: 1 })}</option>
            <option value="ch2">{t('vlab.scope.channel', { n: 2 })}</option>
          </select>
        </div>
        <Choice
          label={t('vlab.scope.trigSlope')}
          value={panel.trigSlope}
          names={SLOPE_NAME}
          onChange={(v) => set('trigSlope', v)}
        />
        <NumberField
          label={t('vlab.scope.trigLevel')}
          unit="V"
          value={panel.trigLevel}
          onCommit={(v) => set('trigLevel', v)}
        />
      </fieldset>

      <Choice
        label={t('vlab.scope.persistence')}
        value={panel.persistence}
        names={PERSISTENCE_NAME}
        onChange={(v) => set('persistence', v)}
      />

      <Choice
        label={t('vlab.scope.startup')}
        value={panel.startup}
        names={STARTUP_NAME}
        onChange={(v) => set('startup', v)}
      />

      <fieldset className="border rounded p-2 mb-2">
        <legend className="h6 float-none w-auto px-1">{t('vlab.scope.cursors')}</legend>
        <div className="form-check mb-2">
          <input
            id={`${id}-cursors`}
            type="checkbox"
            className="form-check-input"
            checked={panel.cursors}
            onChange={(event) => set('cursors', event.target.checked)}
          />
          <label className="form-check-label" htmlFor={`${id}-cursors`}>
            {t('vlab.scope.cursors')}
          </label>
        </div>
        {panel.cursors && (
          <>
            <div className="mb-2">
              <label className="form-label small" htmlFor={`${id}-cursor-source`}>
                {t('vlab.scope.cursorSource')}
              </label>
              <select
                id={`${id}-cursor-source`}
                className="form-select form-select-sm"
                value={panel.cursorSource}
                onChange={(event) => set('cursorSource', event.target.value)}
              >
                <option value="ch1">{t('vlab.scope.channel', { n: 1 })}</option>
                <option value="ch2">{t('vlab.scope.channel', { n: 2 })}</option>
              </select>
            </div>
            <NumberField
              label={t('vlab.scope.cursorA')}
              unit=""
              value={panel.cursorA}
              onCommit={(v) => set('cursorA', v)}
            />
            <NumberField
              label={t('vlab.scope.cursorB')}
              unit=""
              value={panel.cursorB}
              onCommit={(v) => set('cursorB', v)}
            />
          </>
        )}
      </fieldset>
    </div>
  );
}

import { FGEN_IMPEDANCES, FGEN_SHAPES, fgenOpenCircuit, fgenPanel } from '@eee/lab-core';
import type { FgenDisplay, FgenShape, PlacedInstrument } from '@eee/lab-core';
import { formatValue } from '@eee/circuit-engine';
import { useId } from 'react';
import { useT } from '../../../i18n';
import type { MessageKey } from '../../../i18n';
import { useBenchStore } from '../state/benchStore';
import { NumberField } from './fields';
import { useSet } from './instrumentSet';

/*
 * The function generator: output switch, waveform, frequency, amplitude, offset, duty cycle and what the amplitude is
 * calibrated for. Its readout is a sentence made from the settings, so it reads the same to a screen reader as to the eye.
 */

export const SHAPE_NAME: Record<FgenShape, MessageKey> = {
  sine: 'vlab.fgen.shape.sine',
  square: 'vlab.fgen.shape.square',
  triangle: 'vlab.fgen.shape.triangle',
  sawtooth: 'vlab.fgen.shape.sawtooth',
  pulse: 'vlab.fgen.shape.pulse',
};

export function FgenControls({ instrument }: { instrument: PlacedInstrument }) {
  const t = useT();
  const set = useSet(instrument);
  const panel = fgenPanel(instrument);
  const display = useBenchStore((s) => s.solution?.displays[instrument.id]) as
    FgenDisplay | undefined;
  const id = useId();
  const hasDuty = panel.shape === 'square' || panel.shape === 'pulse';
  const peak = display?.openCircuitPeak ?? fgenOpenCircuit(panel).peak;

  const lines = [
    panel.output ? t('vlab.fgen.outputOn') : t('vlab.fgen.off'),
    t('vlab.fgen.readout', {
      shape: t(SHAPE_NAME[panel.shape]),
      frequency: formatValue(panel.frequency, 'Hz', { digits: 4 }),
      amplitude: formatValue(peak, 'V', { digits: 3 }),
      offset: formatValue(panel.offset, 'V', { digits: 3 }),
    }),
  ];
  lines.push(t('vlab.fgen.readoutImpedance', { ohms: panel.outputImpedance }));
  if (hasDuty) lines.push(t('vlab.fgen.readoutDuty', { duty: panel.duty }));
  if (display?.limited === true)
    lines.push(t('vlab.fgen.limited', { peak: formatValue(peak, 'V', { digits: 3 }) }));

  return (
    <div className="vlab-instrument mb-2">
      <div className="mb-2">
        <button
          type="button"
          className={`btn btn-sm ${panel.output ? 'btn-danger' : 'btn-outline-secondary'}`}
          aria-pressed={panel.output}
          onClick={() => set('output', !panel.output)}
        >
          {panel.output ? t('vlab.fgen.outputOn') : t('vlab.fgen.outputOff')}
        </button>
      </div>
      <div className="mb-2">
        <label className="form-label small" htmlFor={`${id}-shape`}>
          {t('vlab.param.shape')}
        </label>
        <select
          id={`${id}-shape`}
          className="form-select form-select-sm"
          value={panel.shape}
          onChange={(event) => set('shape', event.target.value)}
        >
          {FGEN_SHAPES.map((shape) => (
            <option key={shape} value={shape}>
              {t(SHAPE_NAME[shape])}
            </option>
          ))}
        </select>
      </div>
      <NumberField
        label={t('vlab.param.frequency')}
        unit="Hz"
        value={panel.frequency}
        onCommit={(v) => set('frequency', v)}
      />
      <NumberField
        label={t('vlab.param.amplitude')}
        unit="V"
        value={panel.amplitude}
        onCommit={(v) => set('amplitude', v)}
      />
      <NumberField
        label={t('vlab.param.offset')}
        unit="V"
        value={panel.offset}
        onCommit={(v) => set('offset', v)}
      />
      {hasDuty && (
        <NumberField
          label={t('vlab.param.duty')}
          unit="%"
          value={panel.duty}
          onCommit={(v) => set('duty', v)}
        />
      )}
      <div className="mb-2">
        <label className="form-label small" htmlFor={`${id}-load`}>
          {t('vlab.param.load')}
        </label>
        <select
          id={`${id}-load`}
          className="form-select form-select-sm"
          value={panel.load}
          onChange={(event) => set('load', event.target.value)}
        >
          <option value="highz">{t('vlab.fgen.load.highz')}</option>
          <option value="50ohm">{t('vlab.fgen.load.50ohm')}</option>
        </select>
      </div>
      <div className="mb-2">
        <label className="form-label small" htmlFor={`${id}-impedance`}>
          {t('vlab.param.outputImpedance')}
        </label>
        <select
          id={`${id}-impedance`}
          className="form-select form-select-sm"
          value={String(panel.outputImpedance)}
          onChange={(event) => set('outputImpedance', event.target.value)}
        >
          {FGEN_IMPEDANCES.map((ohms) => (
            <option key={ohms} value={ohms}>
              {formatValue(Number(ohms), 'Ω', { digits: 3 })}
            </option>
          ))}
        </select>
      </div>
      <div className="vlab-readout mono mb-2" role="status" aria-live="polite">
        {lines.map((line, i) => (
          <div key={i} className={i === 0 ? 'vlab-readout__value' : 'small'}>
            {line}
          </div>
        ))}
      </div>
      <p className="small text-secondary mb-2">{t('vlab.fgen.note')}</p>
    </div>
  );
}

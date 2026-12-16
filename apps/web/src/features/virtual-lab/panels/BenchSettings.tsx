import { useId } from 'react';
import { useT } from '../../../i18n';
import { ERROR_KEY, useBenchStore } from '../state/benchStore';
import { NumberField } from './fields';

/**
 * The settings of the whole bench (docs/virtual-lab/04 section 2.1): whether a fuse can open, whether the displays show
 * the worst their stated accuracy allows, whether parts take a value inside their tolerance, and how much each
 * contact adds. They are shown when nothing is selected.
 */
export function BenchSettings() {
  const t = useT();
  const settings = useBenchStore((s) => s.history.present.settings);
  const edit = useBenchStore((s) => s.edit);
  const id = useId();
  const set = (
    key: 'toleranceMode' | 'contactResistance' | 'instrumentAccuracy' | 'damage',
    value: unknown,
  ): string | undefined => {
    const error = edit({ type: 'setSetting', key, value });
    return error === undefined ? undefined : t(ERROR_KEY[error]);
  };
  return (
    <fieldset className="vlab-settings mt-3">
      <legend className="h6">{t('vlab.settings.title')}</legend>
      <div className="form-check mb-1">
        <input
          id={`${id}-damage`}
          type="checkbox"
          className="form-check-input"
          checked={settings.damage}
          onChange={(event) => set('damage', event.target.checked)}
        />
        <label className="form-check-label" htmlFor={`${id}-damage`}>
          {t('vlab.settings.damage')}
        </label>
      </div>
      <div className="form-check mb-2">
        <input
          id={`${id}-accuracy`}
          type="checkbox"
          className="form-check-input"
          checked={settings.instrumentAccuracy}
          onChange={(event) => set('instrumentAccuracy', event.target.checked)}
        />
        <label className="form-check-label" htmlFor={`${id}-accuracy`}>
          {t('vlab.settings.accuracy')}
        </label>
      </div>
      <div className="mb-2">
        <label className="form-label small" htmlFor={`${id}-tolerance`}>
          {t('vlab.settings.tolerance')}
        </label>
        <select
          id={`${id}-tolerance`}
          className="form-select form-select-sm"
          value={settings.toleranceMode}
          onChange={(event) => set('toleranceMode', event.target.value)}
        >
          <option value="nominal">{t('vlab.settings.nominal')}</option>
          <option value="sampled">{t('vlab.settings.sampled')}</option>
        </select>
      </div>
      <NumberField
        label={t('vlab.settings.contact')}
        unit="Ω"
        value={settings.contactResistance}
        onCommit={(v) => set('contactResistance', v)}
      />
    </fieldset>
  );
}

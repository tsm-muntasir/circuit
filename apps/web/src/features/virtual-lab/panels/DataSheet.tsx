import { FAILURE_FACTOR, OPAMP_MODELS, objectDef, ratingOf } from '@eee/lab-core';
import type { PlacedPart } from '@eee/lab-core';
import { formatValue } from '@eee/circuit-engine';
import { useT } from '../../../i18n';
import { OBJECT_NAME, PIN_ROLE } from '../names';

/**
 * The data sheet of a part on the bench: what each lead is, what the part is rated for, and for an op-amp the figures
 * of its model. Everything comes from the catalogue, the ratings table and the op-amp models the simulation itself
 * uses, so the sheet cannot say one thing while the circuit behaves by another.
 */
export function DataSheet({ part }: { part: PlacedPart }) {
  const t = useT();
  const def = objectDef(part.type);
  if (def === undefined) return null;
  const rating = ratingOf(part.type, part.params);
  const device = part.params['device'];
  const opamp = typeof device === 'string' ? OPAMP_MODELS[device] : undefined;
  const numbered = def.terminals.length > 4;

  return (
    <details className="vlab-datasheet mb-2">
      <summary className="small">
        {t('vlab.sheet.title', { name: t(OBJECT_NAME[def.type]) })}
      </summary>
      <table className="table table-sm small mb-1">
        <caption className="visually-hidden">{t('vlab.sheet.pinout')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('vlab.sheet.lead')}</th>
            <th scope="col">{t('vlab.sheet.function')}</th>
          </tr>
        </thead>
        <tbody>
          {numbered ? (
            <tr>
              <th scope="row">{`1–${def.terminals.length}`}</th>
              <td>{t('vlab.sheet.numbered')}</td>
            </tr>
          ) : (
            def.terminals.map((terminal) => {
              const role = PIN_ROLE[`${part.type}.${terminal.name}`];
              return (
                <tr key={terminal.name}>
                  <th scope="row">{terminal.name}</th>
                  <td>{role === undefined ? '' : t(role)}</td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
      {rating !== undefined && (
        <p className="small mb-1">
          {t(rating.quantity === 'power' ? 'vlab.sheet.ratingPower' : 'vlab.sheet.ratingCurrent', {
            value: formatValue(rating.value, rating.quantity === 'power' ? 'W' : 'A', {
              digits: 3,
            }),
            failure: FAILURE_FACTOR,
          })}
        </p>
      )}
      {opamp !== undefined && (
        <dl className="small mb-1">
          <Figure
            label={t('vlab.sheet.gain')}
            value={opamp.openLoopGain.toLocaleString('en', { maximumFractionDigits: 0 })}
          />
          <Figure
            label={t('vlab.sheet.gbw')}
            value={formatValue(opamp.gainBandwidth, 'Hz', { digits: 3 })}
          />
          <Figure
            label={t('vlab.sheet.rin')}
            value={formatValue(opamp.inputResistance, 'Ω', { digits: 3 })}
          />
          <Figure
            label={t('vlab.sheet.rout')}
            value={formatValue(opamp.outputResistance, 'Ω', { digits: 3 })}
          />
          <Figure
            label={t('vlab.sheet.swing')}
            value={formatValue(opamp.swingMargin, 'V', { digits: 3 })}
          />
        </dl>
      )}
    </details>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="d-flex justify-content-between">
      <dt className="fw-normal">{label}</dt>
      <dd className="mb-0 mono">{value}</dd>
    </div>
  );
}

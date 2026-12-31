import { defaultParams, objectDef } from '@eee/lab-core';
import type { LibraryEntry } from '@eee/lab-core';
import { useId } from 'react';
import { useT } from '../../../i18n';
import { PartArt } from '../bench/art/PartArt';

/**
 * Everything the library knows about a component: a picture with its pins marked, the pins and what each is for, the limits
 * of the real part, what the bench does when one is passed, what the model is and is not, and where the figures are from.
 * The notes of a data sheet are the library's own text, in English, and the headings are translated.
 */

/** The part drawn large with a numbered dot on each pin, from the positions the catalogue gives. */
export function PinoutPreview({ entry }: { entry: LibraryEntry }) {
  const t = useT();
  const def = objectDef(entry.type);
  if (def === undefined) return null;
  const params = { ...defaultParams(def), ...entry.preset };
  const pad = 4;
  const xs = def.terminals.map((p) => p.at.x);
  const ys = def.terminals.map((p) => p.at.y);
  const left = Math.min(-def.size.w / 2, ...xs) - pad;
  const right = Math.max(def.size.w / 2, ...xs) + pad;
  const top = Math.min(-def.size.h / 2, ...ys) - pad;
  const bottom = Math.max(def.size.h / 2, ...ys) + pad;
  const label = (terminal: string): string =>
    entry.pins.find((p) => p.terminal === terminal)?.pin ?? terminal;
  return (
    <svg
      className="vlab-preview"
      viewBox={`${left} ${top} ${right - left} ${bottom - top}`}
      role="img"
      aria-label={t('vlab.lib.preview', { name: entry.name })}
    >
      <PartArt type={entry.type} params={params} />
      {def.terminals.map((p) => (
        <g key={p.name} data-pin={p.name}>
          <circle cx={p.at.x} cy={p.at.y} r={1.1} className="vlab-preview__dot" />
          <text
            x={p.at.x}
            y={p.at.y + 0.45}
            textAnchor="middle"
            className="vlab-preview__label"
            fontSize={1.3}
          >
            {label(p.name)}
          </text>
        </g>
      ))}
    </svg>
  );
}

export function EntryDatasheet({ entry }: { entry: LibraryEntry }) {
  const t = useT();
  const id = useId();
  return (
    <div className="vlab-sheet small" data-entry={entry.id}>
      <p className="mb-1">
        <span
          className={`badge ${entry.completeness === 'complete' ? 'text-bg-success' : 'text-bg-warning'}`}
        >
          {t(entry.completeness === 'complete' ? 'vlab.lib.complete' : 'vlab.lib.partial')}
        </span>{' '}
        <span className="badge text-bg-secondary">
          {t(`vlab.lib.fidelity.${entry.model.fidelity}`)}
        </span>
      </p>
      {entry.gap !== undefined && (
        <p className="mb-2 text-warning-emphasis">{t('vlab.lib.gap', { gap: entry.gap })}</p>
      )}
      <p className="mb-2">{entry.summary}</p>
      <PinoutPreview entry={entry} />
      <p className="mb-1">{t('vlab.lib.package', { package: entry.package })}</p>
      <table className="table table-sm mb-2">
        <caption className="visually-hidden">{t('vlab.lib.pins')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('vlab.lib.pin')}</th>
            <th scope="col">{t('vlab.lib.pinName')}</th>
            <th scope="col">{t('vlab.lib.pinFunction')}</th>
          </tr>
        </thead>
        <tbody>
          {entry.pins.map((p) => (
            <tr key={p.terminal}>
              <th scope="row">{p.pin ?? p.terminal}</th>
              <td>{p.name}</td>
              <td>{p.function}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h4 className="vlab-sheet__heading" id={`${id}-limits`}>
        {t('vlab.lib.limits')}
      </h4>
      <dl className="mb-2" aria-labelledby={`${id}-limits`}>
        {entry.limits.map((f) => (
          <div key={f.label} className="vlab-sheet__row">
            <dt className="fw-normal">{f.label}</dt>
            <dd className="mb-0">{f.value}</dd>
          </div>
        ))}
      </dl>
      <h4 className="vlab-sheet__heading">{t('vlab.lib.failure')}</h4>
      <p className="mb-2">{entry.failure.text}</p>
      <h4 className="vlab-sheet__heading">{t('vlab.lib.model')}</h4>
      <p className="mb-1">{entry.model.summary}</p>
      {entry.model.simplifications.length > 0 && (
        <>
          <p className="mb-0 fw-semibold">{t('vlab.lib.simplified')}</p>
          <ul className="mb-1 ps-3">
            {entry.model.simplifications.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </>
      )}
      {entry.model.unsupported.length > 0 && (
        <>
          <p className="mb-0 fw-semibold">{t('vlab.lib.unsupported')}</p>
          <ul className="mb-1 ps-3">
            {entry.model.unsupported.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </>
      )}
      <h4 className="vlab-sheet__heading">{t('vlab.lib.reference')}</h4>
      <p className="mb-1">{entry.datasheet.reference}</p>
      <dl className="mb-1" aria-label={t('vlab.lib.figures')}>
        {entry.datasheet.figures.map((f) => (
          <div key={f.label} className="vlab-sheet__row">
            <dt className="fw-normal">{f.label}</dt>
            <dd className="mb-0">{f.value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-secondary mb-0">{t('vlab.lib.english')}</p>
    </div>
  );
}

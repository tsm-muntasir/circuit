import {
  LIBRARY_GROUPS,
  defaultParams,
  groupLibrary,
  libraryEntry,
  objectDef,
  searchLibrary,
} from '@eee/lab-core';
import type { Fidelity, LibraryEntry, LibraryGroup } from '@eee/lab-core';
import { useMemo, useState } from 'react';
import { useT } from '../../../i18n';
import { InstrumentArt } from '../bench/art/InstrumentArt';
import { PartArt } from '../bench/art/PartArt';
import { DRAG_TYPE } from '../bench/BenchCanvas';
import { OBJECT_NAME } from '../names';
import { useBenchStore } from '../state/benchStore';
import { useLibraryPrefs } from '../state/libraryPrefs';
import { EntryDatasheet } from './EntryDatasheet';

type View = 'all' | 'favourites' | 'recent';
const VIEWS: readonly View[] = ['all', 'favourites', 'recent'];
const FIDELITIES: readonly Fidelity[] = ['ideal', 'datasheet-typical', 'behavioural'];

/** A small picture of a library entry, drawn from the same art as the bench. */
function Thumbnail({ entry }: { entry: LibraryEntry }) {
  const def = objectDef(entry.type);
  if (def === undefined) return null;
  const pad = 2;
  const w = def.size.w + pad * 2;
  const h = def.size.h + pad * 2;
  return (
    <svg
      className="vlab-thumb"
      viewBox={`${-w / 2} ${-h / 2} ${w} ${h}`}
      aria-hidden="true"
      focusable="false"
    >
      {def.kind === 'part' ? (
        <PartArt type={def.type} params={{ ...defaultParams(def), ...entry.preset }} />
      ) : (
        <InstrumentArt type={def.type} />
      )}
    </svg>
  );
}

/**
 * The component library. Every entry can be dragged onto the bench, clicked to pick it up and clicked again where it
 * should go, or put down at the keyboard cursor with Enter. Beside each are a star, which keeps it under Favourites, and
 * its data sheet. The list can be searched, shown by group, narrowed by how the part is modelled, and limited to the
 * stars or to what was used last.
 */
export function Tray() {
  const t = useT();
  const armed = useBenchStore((s) => s.ui.armed);
  const send = useBenchStore((s) => s.send);
  const prefs = useLibraryPrefs((s) => s.prefs);
  const toggleFavourite = useLibraryPrefs((s) => s.toggleFavourite);
  const [query, setQuery] = useState('');
  const [view, setView] = useState<View>('all');
  const [group, setGroup] = useState<LibraryGroup | 'all'>('all');
  const [fidelity, setFidelity] = useState<Fidelity | 'any'>('any');
  const [canFail, setCanFail] = useState(false);
  const [partial, setPartial] = useState(false);
  const [inspected, setInspected] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');

  const name = (entry: LibraryEntry): string =>
    entry.id === entry.type && OBJECT_NAME[entry.type] !== undefined
      ? t(OBJECT_NAME[entry.type])
      : entry.name;

  const found = useMemo(() => {
    const matches = searchLibrary(
      {
        query,
        ...(group === 'all' ? {} : { groups: [group] }),
        ...(fidelity === 'any' ? {} : { fidelity: [fidelity] }),
        ...(canFail ? { canFail: true } : {}),
        ...(partial ? { completeness: 'partial' as const } : {}),
        ...(view === 'favourites' ? { ids: prefs.favourites } : {}),
      },
      (e) => e.failure.supported,
    );
    if (view !== 'recent') return matches;
    const order = new Map(prefs.recent.map((id, i) => [id, i]));
    return matches
      .filter((e) => order.has(e.id))
      .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  }, [query, group, fidelity, canFail, partial, view, prefs]);

  const sections: [LibraryGroup | null, LibraryEntry[]][] =
    view === 'recent' ? [[null, found]] : groupLibrary(found);
  const open = inspected === null ? undefined : libraryEntry(inspected);

  const place = (entry: LibraryEntry): void => {
    send({ type: 'placeAtCursor', objectType: entry.id });
    const made = useBenchStore.getState().ui.selection[0];
    setAnnouncement(
      made === undefined
        ? ''
        : t('vlab.tray.placed', { name: name(entry), ref: refOf(made.id, made.kind) }),
    );
  };

  return (
    <section className="vlab-tray" aria-labelledby="vlab-tray-title">
      <h2 id="vlab-tray-title" className="h6 mb-2">
        {t('vlab.tray.title')}
      </h2>
      <p className="visually-hidden" role="status" aria-live="polite">
        {announcement}
      </p>
      <label className="visually-hidden" htmlFor="vlab-tray-search">
        {t('vlab.tray.search')}
      </label>
      <input
        id="vlab-tray-search"
        type="search"
        className="form-control form-control-sm mb-2"
        placeholder={t('vlab.tray.search')}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div
        className="btn-group btn-group-sm w-100 mb-2"
        role="group"
        aria-label={t('vlab.lib.views')}
      >
        {VIEWS.map((v) => (
          <button
            key={v}
            type="button"
            className={`btn btn-outline-secondary${view === v ? ' active' : ''}`}
            aria-pressed={view === v}
            onClick={() => setView(v)}
          >
            {t(
              v === 'all'
                ? 'vlab.lib.viewAll'
                : v === 'favourites'
                  ? 'vlab.lib.viewFavourites'
                  : 'vlab.lib.viewRecent',
            )}
          </button>
        ))}
      </div>
      <details className="vlab-filters mb-2">
        <summary className="small">{t('vlab.lib.filters')}</summary>
        <label className="visually-hidden" htmlFor="vlab-lib-group">
          {t('vlab.lib.groupAll')}
        </label>
        <select
          id="vlab-lib-group"
          className="form-select form-select-sm mb-1"
          value={group}
          onChange={(event) => setGroup(event.target.value as LibraryGroup | 'all')}
        >
          <option value="all">{t('vlab.lib.groupAll')}</option>
          {LIBRARY_GROUPS.map((g) => (
            <option key={g} value={g}>
              {t(`vlab.lib.group.${g}`)}
            </option>
          ))}
        </select>
        <label className="visually-hidden" htmlFor="vlab-lib-fidelity">
          {t('vlab.lib.fidelityAny')}
        </label>
        <select
          id="vlab-lib-fidelity"
          className="form-select form-select-sm mb-1"
          value={fidelity}
          onChange={(event) => setFidelity(event.target.value as Fidelity | 'any')}
        >
          <option value="any">{t('vlab.lib.fidelityAny')}</option>
          {FIDELITIES.map((f) => (
            <option key={f} value={f}>
              {t(`vlab.lib.fidelity.${f}`)}
            </option>
          ))}
        </select>
        <div className="form-check small">
          <input
            id="vlab-lib-fail"
            type="checkbox"
            className="form-check-input"
            checked={canFail}
            onChange={(event) => setCanFail(event.target.checked)}
          />
          <label className="form-check-label" htmlFor="vlab-lib-fail">
            {t('vlab.lib.canFail')}
          </label>
        </div>
        <div className="form-check small">
          <input
            id="vlab-lib-partial"
            type="checkbox"
            className="form-check-input"
            checked={partial}
            onChange={(event) => setPartial(event.target.checked)}
          />
          <label className="form-check-label" htmlFor="vlab-lib-partial">
            {t('vlab.lib.partialOnly')}
          </label>
        </div>
      </details>
      <p className="small text-secondary mb-1" aria-live="polite">
        {t('vlab.lib.count', { count: found.length })}
      </p>
      {open !== undefined && (
        <div
          className="vlab-detail panel mb-2"
          role="region"
          aria-label={t('vlab.lib.info', { name: name(open) })}
        >
          <div className="d-flex align-items-center mb-1">
            <h3 className="h6 mb-0 me-auto">{name(open)}</h3>
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary"
              onClick={() => setInspected(null)}
            >
              <i className="bi bi-x-lg" aria-hidden="true" />
              <span className="visually-hidden">
                {t('vlab.lib.hideInfo', { name: name(open) })}
              </span>
            </button>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-primary mb-2"
            onClick={() => send({ type: 'arm', objectType: open.id })}
          >
            {t('vlab.lib.place')}
          </button>
          <EntryDatasheet entry={open} />
        </div>
      )}
      {found.length === 0 && (
        <p className="small text-secondary">
          {view === 'favourites' && query === ''
            ? t('vlab.lib.noFavourites')
            : view === 'recent' && query === ''
              ? t('vlab.lib.noRecent')
              : t('vlab.tray.noMatch', { query })}
        </p>
      )}
      {sections.map(([g, items]) => (
        <div key={g ?? 'recent'} className="vlab-tray__group">
          {g !== null && <h3 className="vlab-tray__heading">{t(`vlab.lib.group.${g}`)}</h3>}
          <ul className="list-unstyled mb-2">
            {items.map((entry) => {
              const label = name(entry);
              const active = armed === entry.id;
              const starred = prefs.favourites.includes(entry.id);
              return (
                <li key={entry.id} className="vlab-tray__row">
                  <button
                    type="button"
                    className={`vlab-tray__item${active ? ' is-active' : ''}`}
                    aria-pressed={active}
                    draggable
                    title={t('vlab.tray.itemHelp', { name: label })}
                    onDragStart={(event) => {
                      event.dataTransfer.setData(DRAG_TYPE, entry.id);
                      event.dataTransfer.effectAllowed = 'copy';
                    }}
                    onClick={() => send({ type: 'arm', objectType: active ? null : entry.id })}
                    onKeyDown={(event) => {
                      // Enter puts the part down at once, at the bench's keyboard cursor.
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        place(entry);
                      }
                    }}
                  >
                    <Thumbnail entry={entry} />
                    <span className="vlab-tray__label">{label}</span>
                  </button>
                  <button
                    type="button"
                    className="vlab-tray__icon"
                    aria-pressed={starred}
                    onClick={() => toggleFavourite(entry.id)}
                  >
                    <i
                      className={`bi ${starred ? 'bi-star-fill' : 'bi-star'}`}
                      aria-hidden="true"
                    />
                    {/* Hidden text and not an aria-label, which a search for the field of that name would find. */}
                    <span className="visually-hidden">
                      {t(starred ? 'vlab.lib.unfavourite' : 'vlab.lib.favourite', { name: label })}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="vlab-tray__icon"
                    aria-expanded={inspected === entry.id}
                    onClick={() => setInspected(inspected === entry.id ? null : entry.id)}
                  >
                    <i className="bi bi-info-circle" aria-hidden="true" />
                    <span className="visually-hidden">{t('vlab.lib.info', { name: label })}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}

function refOf(id: string, kind: string): string {
  const doc = useBenchStore.getState().history.present;
  const list = kind === 'part' ? doc.parts : kind === 'instrument' ? doc.instruments : [];
  return list.find((o) => o.id === id)?.ref ?? id;
}

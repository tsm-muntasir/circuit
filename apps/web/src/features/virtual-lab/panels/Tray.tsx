import { CATALOGUE, defaultParams } from '@eee/lab-core';
import type { Category, ObjectDef } from '@eee/lab-core';
import { useMemo, useState } from 'react';
import { useT } from '../../../i18n';
import { InstrumentArt } from '../bench/art/InstrumentArt';
import { PartArt } from '../bench/art/PartArt';
import { DRAG_TYPE } from '../bench/BenchCanvas';
import { CATEGORY_NAME, CATEGORY_ORDER, OBJECT_NAME } from '../names';
import { useBenchStore } from '../state/benchStore';

/** A small picture of a catalogue entry, drawn from the same art as the bench. */
function Thumbnail({ def }: { def: ObjectDef }) {
  const pad = 2;
  const w = def.size.w + pad * 2;
  const h = def.size.h + pad * 2;
  // The instruments are large, and a pixel of the tray is wide in millimetres.
  return (
    <svg
      className="vlab-thumb"
      viewBox={`${-w / 2} ${-h / 2} ${w} ${h}`}
      aria-hidden="true"
      focusable="false"
    >
      {def.kind === 'part' ? (
        <PartArt type={def.type} params={defaultParams(def)} />
      ) : (
        <InstrumentArt type={def.type} />
      )}
    </svg>
  );
}

/**
 * The component tray: the things that can be taken to the bench. An item can be dragged onto the bench, or clicked to
 * pick it up and then clicked where it should go, or put down at once, at the keyboard cursor, with Enter.
 */
export function Tray() {
  const t = useT();
  const armed = useBenchStore((s) => s.ui.armed);
  const send = useBenchStore((s) => s.send);
  const [query, setQuery] = useState('');
  const [announcement, setAnnouncement] = useState('');

  const groups = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return CATEGORY_ORDER.map((category: Category) => ({
      category,
      items: CATALOGUE.filter(
        (def) =>
          def.category === category &&
          (needle === '' ||
            t(OBJECT_NAME[def.type]).toLowerCase().includes(needle) ||
            def.refPrefix.toLowerCase() === needle),
      ),
    })).filter((group) => group.items.length > 0);
  }, [query, t]);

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
      {groups.length === 0 && (
        <p className="small text-secondary">{t('vlab.tray.noMatch', { query })}</p>
      )}
      {groups.map(({ category, items }) => (
        <div key={category} className="vlab-tray__group">
          <h3 className="vlab-tray__heading">{t(CATEGORY_NAME[category])}</h3>
          <ul className="list-unstyled mb-2">
            {items.map((def) => {
              const name = t(OBJECT_NAME[def.type]);
              const active = armed === def.type;
              return (
                <li key={def.type}>
                  <button
                    type="button"
                    className={`vlab-tray__item${active ? ' is-active' : ''}`}
                    aria-pressed={active}
                    draggable
                    title={t('vlab.tray.itemHelp', { name })}
                    onDragStart={(event) => {
                      event.dataTransfer.setData(DRAG_TYPE, def.type);
                      event.dataTransfer.effectAllowed = 'copy';
                    }}
                    onClick={() => send({ type: 'arm', objectType: active ? null : def.type })}
                    onKeyDown={(event) => {
                      // Enter puts the part down at once, in the middle of the bench's keyboard cursor.
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        send({ type: 'placeAtCursor', objectType: def.type });
                        const made = useBenchStore.getState().ui.selection[0];
                        setAnnouncement(
                          made === undefined
                            ? ''
                            : t('vlab.tray.placed', { name, ref: refOf(made.id, made.kind) }),
                        );
                      }
                    }}
                  >
                    <Thumbnail def={def} />
                    <span className="vlab-tray__label">{name}</span>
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

function refOf(id: string, kind: 'board' | 'part' | 'instrument'): string {
  const doc = useBenchStore.getState().history.present;
  const list = kind === 'part' ? doc.parts : kind === 'instrument' ? doc.instruments : [];
  return list.find((o) => o.id === id)?.ref ?? id;
}

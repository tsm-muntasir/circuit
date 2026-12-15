import { COMPONENT_DEFS, COMPONENT_TYPES } from '@eee/circuit-engine';
import type { ComponentCategory, ComponentType } from '@eee/circuit-engine';
import { useMemo, useState } from 'react';
import { useT } from '../../../i18n';
import type { MessageKey } from '../../../i18n';
import { useFavoritesStore } from '../../favorites/favoritesStore';
import { FavoriteStar } from '../../favorites/FavoriteStar';
import { useDesignerStore } from '../store/designerStore';
import { ComponentSymbol } from './ComponentSymbol';

const CATEGORIES: readonly { key: ComponentCategory; label: MessageKey }[] = [
  { key: 'basic', label: 'designer.palette.basic' },
  { key: 'semiconductor', label: 'designer.palette.semiconductor' },
  { key: 'ac', label: 'designer.palette.ac' },
  { key: 'advanced', label: 'designer.palette.advanced' },
];

/** Component library (docs/06 section 3): searchable, collapsible categories, click or drag to place. */
export function Palette() {
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const placing = useDesignerStore((s) => s.placing);
  const armPlacing = useDesignerStore((s) => s.armPlacing);
  const t = useT();
  const [announcement, setAnnouncement] = useState('');
  const favourites = useFavoritesStore((s) => s.components);

  /** Enter on a part places it at once, in the middle of the view, for people not using a pointer (NFR-10). */
  const placeNow = (type: ComponentType): void => {
    const ref = useDesignerStore.getState().placeAtCentre(type);
    setAnnouncement(
      ref === null
        ? t('designer.palette.placeFailed', { name: COMPONENT_DEFS[type].label })
        : t('designer.palette.placed', { ref }),
    );
  };
  const standard = useDesignerStore((s) => s.session.history.present.settings.symbolStandard);

  const grouped = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matches = (type: ComponentType): boolean => {
      const def = COMPONENT_DEFS[type];
      return (
        needle === '' ||
        def.label.toLowerCase().includes(needle) ||
        type.includes(needle) ||
        def.refPrefix.toLowerCase() === needle
      );
    };
    // The user's starred parts come first, and also stay in their own category.
    const starred = COMPONENT_TYPES.filter((type) => favourites.includes(type) && matches(type));
    const groups = CATEGORIES.map((category) => ({
      ...category,
      label: t(category.label),
      items: COMPONENT_TYPES.filter(
        (type) => COMPONENT_DEFS[type].category === category.key && matches(type),
      ),
    })).filter((category) => category.items.length > 0);
    return starred.length === 0
      ? groups
      : [{ key: 'favourites' as const, label: t('fav.group'), items: starred }, ...groups];
  }, [query, favourites, t]);

  const toggle = (key: string): void => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <section className="panel palette" aria-labelledby="palette-title">
      <h2 id="palette-title" className="h6 mb-2">
        {t('designer.palette.title')}
      </h2>
      <p className="visually-hidden" role="status" aria-live="polite">
        {announcement}
      </p>
      <label className="visually-hidden" htmlFor="palette-search">
        {t('designer.palette.search')}
      </label>
      <input
        id="palette-search"
        type="search"
        className="form-control form-control-sm mb-2"
        placeholder={t('designer.palette.search')}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {grouped.length === 0 && (
        <p className="text-secondary small">{t('designer.palette.noMatch', { query })}</p>
      )}
      {grouped.map((category) => {
        const open = query.trim() !== '' || !collapsed.has(category.key);
        return (
          <div key={category.key} className="palette__group">
            <button
              type="button"
              className="palette__heading"
              aria-expanded={open}
              onClick={() => toggle(category.key)}
            >
              <i className={`bi bi-chevron-${open ? 'down' : 'right'}`} aria-hidden="true" />
              {category.label}
            </button>
            {open && (
              <ul className="palette__list">
                {category.items.map((type) => (
                  <PaletteItem
                    key={type}
                    type={type}
                    active={placing === type}
                    standard={standard}
                    onPick={() => armPlacing(placing === type ? null : type)}
                    onPlace={() => placeNow(type)}
                  />
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </section>
  );
}

interface PaletteItemProps {
  type: ComponentType;
  active: boolean;
  standard: 'ANSI' | 'IEC';
  onPick: () => void;
  onPlace: () => void;
}

function PaletteItem({ type, active, standard, onPick, onPlace }: PaletteItemProps) {
  const t = useT();
  const def = COMPONENT_DEFS[type];
  return (
    <li>
      <button
        type="button"
        className={`palette__item${active ? ' is-active' : ''}`}
        aria-pressed={active}
        draggable
        onDragStart={(event) => {
          event.dataTransfer.setData('application/x-eee-component', type);
          event.dataTransfer.effectAllowed = 'copy';
        }}
        onClick={onPick}
        onKeyDown={(event) => {
          // Enter places the part straight away. Space still arms it, like a click.
          if (event.key === 'Enter') {
            event.preventDefault();
            onPlace();
          }
        }}
        title={t('designer.palette.itemHelp', { name: def.label })}
      >
        <svg className="palette__symbol" viewBox="-70 -50 140 100" aria-hidden="true">
          <g className="designer-component">
            <ComponentSymbol type={type} standard={standard} />
          </g>
        </svg>
        <span className="palette__label">{def.label}</span>
      </button>
      <FavoriteStar kind="component" id={type} name={def.label} className="palette__star" />
    </li>
  );
}

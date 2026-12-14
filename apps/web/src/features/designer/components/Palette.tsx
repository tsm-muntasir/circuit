import { COMPONENT_DEFS, COMPONENT_TYPES } from '@eee/circuit-engine';
import type { ComponentCategory, ComponentType } from '@eee/circuit-engine';
import { useMemo, useState } from 'react';
import { useDesignerStore } from '../store/designerStore';
import { ComponentSymbol } from './ComponentSymbol';

const CATEGORIES: readonly { key: ComponentCategory; label: string }[] = [
  { key: 'basic', label: 'Basic' },
  { key: 'semiconductor', label: 'Semiconductors' },
  { key: 'ac', label: 'AC' },
  { key: 'advanced', label: 'Advanced' },
];

/** Component library (docs/06 section 3): searchable, collapsible categories, click or drag to place. */
export function Palette() {
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<ReadonlySet<ComponentCategory>>(new Set());
  const placing = useDesignerStore((s) => s.placing);
  const armPlacing = useDesignerStore((s) => s.armPlacing);
  const standard = useDesignerStore((s) => s.session.history.present.settings.symbolStandard);

  const grouped = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return CATEGORIES.map((category) => ({
      ...category,
      items: COMPONENT_TYPES.filter((type) => {
        const def = COMPONENT_DEFS[type];
        if (def.category !== category.key) return false;
        return (
          needle === '' ||
          def.label.toLowerCase().includes(needle) ||
          type.includes(needle) ||
          def.refPrefix.toLowerCase() === needle
        );
      }),
    })).filter((category) => category.items.length > 0);
  }, [query]);

  const toggle = (key: ComponentCategory): void => {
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
        Components
      </h2>
      <label className="visually-hidden" htmlFor="palette-search">
        Search components
      </label>
      <input
        id="palette-search"
        type="search"
        className="form-control form-control-sm mb-2"
        placeholder="Search components"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {grouped.length === 0 && (
        <p className="text-secondary small">No component matches "{query}".</p>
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
}

function PaletteItem({ type, active, standard, onPick }: PaletteItemProps) {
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
        title={`${def.label}. Click, then click the canvas to place it, or drag it onto the canvas.`}
      >
        <svg className="palette__symbol" viewBox="-70 -50 140 100" aria-hidden="true">
          <g className="designer-component">
            <ComponentSymbol type={type} standard={standard} />
          </g>
        </svg>
        <span className="palette__label">{def.label}</span>
      </button>
    </li>
  );
}

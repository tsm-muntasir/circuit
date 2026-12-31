import { ALIGN_HOWS, WIRE_COLOURS, alignMinimum } from '@eee/lab-core';
import type { ObjectRef, Point } from '@eee/lab-core';
import { useEffect, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { useT } from '../../../i18n';
import { ALIGN_LABEL, WIRE_COLOUR_LABEL } from '../names';
import { useBenchStore } from '../state/benchStore';
import { WIRE_COLOUR_HEX } from './WireView';

/**
 * The menu of a right click (or the Menu key, or Shift+F10) on the bench. What it offers depends on what is under
 * the pointer: an object, several, a wire, or the bare table. Each entry does what the toolbar or the key does, by
 * the same events, so the menu adds no behaviour of its own.
 */

export interface MenuState {
  /** Where it opens, in pixels from the corner of the bench. */
  at: Point;
}

interface Entry {
  id: string;
  label: string;
  hint?: string;
  /** The same shortcut for assistive technology, in the form aria-keyshortcuts takes. */
  keys?: string;
  run: () => void;
  swatch?: string;
  checked?: boolean;
}

export function ContextMenu({
  menu,
  selection,
  onClose,
}: {
  menu: MenuState;
  selection: readonly ObjectRef[];
  onClose: () => void;
}) {
  const t = useT();
  const send = useBenchStore((s) => s.send);
  const edit = useBenchStore((s) => s.edit);
  const fit = useBenchStore((s) => s.fit);
  const snap = useBenchStore((s) => s.ui.snap);
  const grid = useBenchStore((s) => s.ui.grid);
  const pins = useBenchStore((s) => s.ui.pinLabels);
  const canvas = useBenchStore((s) => s.canvas);
  const ref = useRef<HTMLDivElement>(null);

  const key =
    (k: string, ctrl = false, shift = false): (() => void) =>
    () =>
      send({ type: 'key', key: k, shift, ctrl });
  const movable = selection.filter((r) => r.kind !== 'wire');
  const wire = selection.length === 1 && selection[0]!.kind === 'wire' ? selection[0]! : null;

  const entries: Entry[] = [];
  if (selection.length > 0) {
    entries.push(
      { id: 'rotate', label: t('vlab.toolbar.rotate'), run: key('r') },
      { id: 'duplicate', label: t('vlab.toolbar.duplicate'), run: key('d', true) },
      { id: 'delete', label: t('vlab.toolbar.delete'), run: key('Delete') },
    );
  }
  if (wire !== null) {
    for (const colour of WIRE_COLOURS) {
      entries.push({
        id: `colour-${colour}`,
        label: t(WIRE_COLOUR_LABEL[colour]),
        swatch: WIRE_COLOUR_HEX[colour].body,
        run: () => void edit({ type: 'setWireColour', id: wire.id, colour }),
      });
    }
  }
  for (const how of ALIGN_HOWS) {
    if (movable.length >= alignMinimum(how)) {
      entries.push({
        id: `align-${how}`,
        label: t(ALIGN_LABEL[how]),
        run: () => void edit({ type: 'align', targets: movable, how }),
      });
    }
  }
  if (selection.length === 0) {
    entries.push(
      {
        id: 'select-all',
        label: t('vlab.menu.selectAll'),
        hint: 'Ctrl+A',
        keys: 'Control+A',
        run: key('a', true),
      },
      { id: 'fit', label: t('vlab.toolbar.fitTitle'), run: fit },
    );
  }
  entries.push(
    {
      id: 'grid',
      label: t('vlab.toolbar.grid'),
      checked: grid,
      run: () => send({ type: 'toggle', option: 'grid' }),
    },
    {
      id: 'snap',
      label: t('vlab.toolbar.snap'),
      checked: snap,
      run: () => send({ type: 'toggle', option: 'snap' }),
    },
    {
      id: 'pins',
      label: t('vlab.toolbar.pins'),
      checked: pins,
      run: () => send({ type: 'toggle', option: 'pinLabels' }),
    },
  );

  // Focus the first entry, and close on a press anywhere else.
  useEffect(() => {
    ref.current
      ?.querySelector<HTMLElement>('[role="menuitem"], [role="menuitemcheckbox"]')
      ?.focus();
    const away = (event: PointerEvent): void => {
      if (ref.current !== null && !ref.current.contains(event.target as Node)) onClose();
    };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [onClose]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[(at + 1) % items.length]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[(at - 1 + items.length) % items.length]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1]?.focus();
    }
  };

  // Keep the menu inside the bench: 14 rem wide, and about 2 rem for each entry.
  const width = 224;
  const height = entries.length * 32 + 12;
  const left = Math.max(4, Math.min(menu.at.x, canvas.w - width - 4));
  const top = Math.max(4, Math.min(menu.at.y, canvas.h - height - 4));

  return (
    <div
      ref={ref}
      className="vlab-menu"
      role="menu"
      aria-label={t('vlab.menu.label')}
      style={{ left, top, width }}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      {entries.map((entry) => (
        <button
          key={entry.id}
          type="button"
          role={entry.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
          aria-checked={entry.checked}
          className="vlab-menu__item"
          aria-keyshortcuts={entry.keys}
          onClick={() => {
            onClose();
            entry.run();
          }}
        >
          {entry.swatch !== undefined && (
            <span
              className="vlab-swatch__chip"
              style={{ background: entry.swatch }}
              aria-hidden="true"
            />
          )}
          {entry.checked !== undefined && (
            <i
              className={`bi ${entry.checked ? 'bi-check-square' : 'bi-square'}`}
              aria-hidden="true"
            />
          )}
          <span>{entry.label}</span>
          {entry.hint !== undefined && <kbd aria-hidden="true">{entry.hint}</kbd>}
        </button>
      ))}
    </div>
  );
}

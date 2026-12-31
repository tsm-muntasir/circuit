import { useEffect, useRef } from 'react';
import { useT } from '../../../i18n';
import type { MessageKey } from '../../../i18n';
import { useBenchStore } from '../state/benchStore';

/** The keys of the bench, grouped by what they do. The words come from the catalogue; the keys are as typed. */
interface Row {
  /** The keys, as they are typed. Not translated. */
  keys?: string;
  /** What is done with the pointer instead, in words. */
  words?: MessageKey;
  does: MessageKey;
}

const GROUPS: readonly { title: MessageKey; rows: readonly Row[] }[] = [
  {
    title: 'vlab.help.tools',
    rows: [
      { keys: 'V', does: 'vlab.toolbar.select' },
      { keys: 'W', does: 'vlab.toolbar.wire' },
      { keys: 'H', does: 'vlab.toolbar.pan' },
      { words: 'vlab.help.spaceDrag', does: 'vlab.help.panTemporarily' },
      { keys: 'Esc', does: 'vlab.help.cancel' },
    ],
  },
  {
    title: 'vlab.help.objects',
    rows: [
      { keys: 'Enter', does: 'vlab.help.enter' },
      { keys: '← ↑ → ↓', does: 'vlab.help.nudge' },
      { keys: 'Shift + ← ↑ → ↓', does: 'vlab.help.nudgeBig' },
      { keys: 'R / Shift+R', does: 'vlab.help.rotate' },
      { keys: 'Ctrl+D', does: 'vlab.toolbar.duplicate' },
      { keys: 'Del', does: 'vlab.toolbar.delete' },
      { keys: 'Ctrl+A', does: 'vlab.menu.selectAll' },
      { keys: 'Ctrl+Z / Ctrl+Y', does: 'vlab.help.undoRedo' },
    ],
  },
  {
    title: 'vlab.help.wires',
    rows: [
      { words: 'vlab.help.clickClick', does: 'vlab.help.wireClick' },
      { words: 'vlab.help.drag', does: 'vlab.help.wireDrag' },
      { words: 'vlab.help.shiftHeld', does: 'vlab.help.wireShift' },
    ],
  },
  {
    title: 'vlab.help.view',
    rows: [
      { keys: '+ / -', does: 'vlab.help.zoom' },
      { keys: '0', does: 'vlab.toolbar.fitTitle' },
      { keys: 'G', does: 'vlab.toolbar.grid' },
      { keys: 'S', does: 'vlab.toolbar.snap' },
      { keys: 'P', does: 'vlab.toolbar.pins' },
      { keys: 'Shift+F10', does: 'vlab.help.menu' },
      { keys: '?', does: 'vlab.help.thisList' },
    ],
  },
];

/** A list of the shortcuts, opened from the toolbar or with ?, and closed with Esc. */
export function ShortcutHelp() {
  const t = useT();
  const open = useBenchStore((s) => s.helpOpen);
  const setHelp = useBenchStore((s) => s.setHelp);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) ref.current?.focus();
  }, [open]);

  if (!open) return null;
  return (
    <div
      ref={ref}
      className="vlab-help panel"
      role="dialog"
      aria-modal="false"
      aria-labelledby="vlab-help-title"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          setHelp(false);
        }
      }}
    >
      <div className="d-flex align-items-center mb-2">
        <h2 id="vlab-help-title" className="h6 mb-0 me-auto">
          {t('vlab.help.title')}
        </h2>
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary"
          onClick={() => setHelp(false)}
        >
          {t('vlab.help.close')}
        </button>
      </div>
      <div className="vlab-help__grid">
        {GROUPS.map((group) => (
          <section key={group.title}>
            <h3 className="vlab-tray__heading mt-0">{t(group.title)}</h3>
            <dl className="mb-0 small">
              {group.rows.map((row) => (
                <div key={row.does} className="vlab-help__row">
                  <dt>{row.keys !== undefined ? <kbd>{row.keys}</kbd> : t(row.words!)}</dt>
                  <dd className="mb-0">{t(row.does)}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </div>
  );
}

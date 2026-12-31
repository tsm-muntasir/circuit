import { WIRE_COLOURS, canRedo, canUndo } from '@eee/lab-core';
import type { ReactNode } from 'react';
import { useT } from '../../../i18n';
import { WIRE_COLOUR_HEX } from '../bench/WireView';
import { WIRE_COLOUR_LABEL } from '../names';
import { useBenchStore } from '../state/benchStore';

function ToolButton({
  label,
  icon,
  onClick,
  pressed,
  disabled,
  children,
}: {
  label: string;
  icon: string;
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`btn btn-sm btn-outline-secondary${pressed === true ? ' active' : ''}`}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
    >
      <i className={`bi bi-${icon}`} aria-hidden="true" />
      {children}
    </button>
  );
}

/** Tool, history, edit and view controls. Every control has a text label for screen readers. */
export function Toolbar({ children }: { children?: ReactNode }) {
  const t = useT();
  const history = useBenchStore((s) => s.history);
  const tool = useBenchStore((s) => s.ui.tool);
  const selection = useBenchStore((s) => s.ui.selection);
  const wireColour = useBenchStore((s) => s.ui.wireColour);
  const zoom = useBenchStore((s) => s.ui.view.zoom);
  const snap = useBenchStore((s) => s.ui.snap);
  const grid = useBenchStore((s) => s.ui.grid);
  const pinLabels = useBenchStore((s) => s.ui.pinLabels);
  const helpOpen = useBenchStore((s) => s.helpOpen);
  const setHelp = useBenchStore((s) => s.setHelp);
  const send = useBenchStore((s) => s.send);
  const undo = useBenchStore((s) => s.undo);
  const redo = useBenchStore((s) => s.redo);
  const zoomBy = useBenchStore((s) => s.zoomBy);
  const fit = useBenchStore((s) => s.fit);
  const resetBench = useBenchStore((s) => s.resetBench);
  const has = selection.length > 0;
  const percent = Math.round(zoom * 100);

  return (
    <div className="vlab-toolbar panel" role="toolbar" aria-label={t('vlab.toolbar.label')}>
      <div className="btn-group btn-group-sm" role="group" aria-label={t('vlab.toolbar.tool')}>
        <ToolButton
          label={t('vlab.toolbar.select')}
          icon="cursor"
          pressed={tool === 'select'}
          onClick={() => send({ type: 'setTool', tool: 'select' })}
        />
        <ToolButton
          label={t('vlab.toolbar.wire')}
          icon="bezier2"
          pressed={tool === 'wire'}
          onClick={() => send({ type: 'setTool', tool: 'wire' })}
        />
        <ToolButton
          label={t('vlab.toolbar.pan')}
          icon="arrows-move"
          pressed={tool === 'pan'}
          onClick={() => send({ type: 'setTool', tool: 'pan' })}
        />
      </div>
      {tool === 'wire' && (
        <div
          className="btn-group btn-group-sm"
          role="group"
          aria-label={t('vlab.toolbar.wireColour')}
        >
          {WIRE_COLOURS.map((colour) => (
            <button
              key={colour}
              type="button"
              className={`btn btn-sm btn-outline-secondary vlab-swatch${wireColour === colour ? ' active' : ''}`}
              aria-label={t(WIRE_COLOUR_LABEL[colour])}
              title={t(WIRE_COLOUR_LABEL[colour])}
              aria-pressed={wireColour === colour}
              onClick={() => send({ type: 'setWireColour', colour })}
            >
              <span
                className="vlab-swatch__chip"
                style={{ background: WIRE_COLOUR_HEX[colour].body }}
                aria-hidden="true"
              />
            </button>
          ))}
        </div>
      )}
      <div className="btn-group btn-group-sm" role="group" aria-label={t('vlab.toolbar.history')}>
        <ToolButton
          label={t('vlab.toolbar.undo')}
          icon="arrow-counterclockwise"
          disabled={!canUndo(history)}
          onClick={undo}
        />
        <ToolButton
          label={t('vlab.toolbar.redo')}
          icon="arrow-clockwise"
          disabled={!canRedo(history)}
          onClick={redo}
        />
      </div>
      <div className="btn-group btn-group-sm" role="group" aria-label={t('vlab.toolbar.edit')}>
        <ToolButton
          label={t('vlab.toolbar.rotate')}
          icon="arrow-repeat"
          disabled={!has}
          onClick={() => send({ type: 'key', key: 'r', shift: false, ctrl: false })}
        />
        <ToolButton
          label={t('vlab.toolbar.duplicate')}
          icon="copy"
          disabled={!has}
          onClick={() => send({ type: 'key', key: 'd', shift: false, ctrl: true })}
        />
        <ToolButton
          label={t('vlab.toolbar.delete')}
          icon="trash"
          disabled={!has}
          onClick={() => send({ type: 'key', key: 'Delete', shift: false, ctrl: false })}
        />
      </div>
      <div className="btn-group btn-group-sm" role="group" aria-label={t('vlab.toolbar.view')}>
        <ToolButton label={t('vlab.toolbar.zoomOut')} icon="zoom-out" onClick={() => zoomBy(0.8)} />
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary"
          onClick={fit}
          aria-label={t('vlab.toolbar.fit', { zoom: percent })}
          title={t('vlab.toolbar.fitTitle')}
        >
          {percent}%
        </button>
        <ToolButton label={t('vlab.toolbar.zoomIn')} icon="zoom-in" onClick={() => zoomBy(1.25)} />
      </div>
      <div className="btn-group btn-group-sm" role="group" aria-label={t('vlab.toolbar.aids')}>
        <ToolButton
          label={t('vlab.toolbar.snap')}
          icon="magnet"
          pressed={snap}
          onClick={() => send({ type: 'toggle', option: 'snap' })}
        />
        <ToolButton
          label={t('vlab.toolbar.grid')}
          icon="grid-3x3"
          pressed={grid}
          onClick={() => send({ type: 'toggle', option: 'grid' })}
        />
        <ToolButton
          label={t('vlab.toolbar.pins')}
          icon="tag"
          pressed={pinLabels}
          onClick={() => send({ type: 'toggle', option: 'pinLabels' })}
        />
        <ToolButton
          label={t('vlab.toolbar.help')}
          icon="keyboard"
          pressed={helpOpen}
          onClick={() => setHelp(!helpOpen)}
        />
      </div>
      <button
        type="button"
        className="btn btn-sm btn-outline-danger"
        onClick={() => {
          if (window.confirm(t('vlab.toolbar.resetConfirm'))) resetBench();
        }}
      >
        <i className="bi bi-eraser" aria-hidden="true" /> {t('vlab.toolbar.reset')}
      </button>
      {children}
    </div>
  );
}

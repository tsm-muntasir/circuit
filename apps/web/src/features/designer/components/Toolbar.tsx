import { SAMPLES, canRedo, canUndo, currentDocument } from '@eee/circuit-engine';
import { useRef } from 'react';
import type { ReactNode } from 'react';
import { useT } from '../../../i18n';
import { renderPng, renderSvg } from '../export/exportImage';
import {
  downloadDocument,
  downloadText,
  readDocumentFile,
  safeFileName,
} from '../services/documentStorage';
import { useDesignerStore, zoomAround } from '../store/designerStore';

interface ToolbarProps {
  /** Where the circuit is saved, and whether it is, for the status line. */
  statusText: string;
  fit: () => void;
  viewCentre: () => { x: number; y: number };
  /** Controls for the project the circuit belongs to, if any. */
  projectControls?: ReactNode;
}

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

/** Tool, edit, view and file controls (docs/06 section 3). Every control has a text label for screen readers. */
export function Toolbar({ statusText, fit, viewCentre, projectControls }: ToolbarProps) {
  const t = useT();
  const fileInput = useRef<HTMLInputElement>(null);
  const store = useDesignerStore;
  const session = useDesignerStore((s) => s.session);
  const tool = useDesignerStore((s) => s.tool);
  const viewport = useDesignerStore((s) => s.viewport);
  const doc = currentDocument(session);
  const hasSelection = Object.values(session.selection).some((ids) => ids.length > 0);
  const isEmpty = Object.keys(doc.components).length === 0 && Object.keys(doc.wires).length === 0;

  const confirmReplace = (): boolean =>
    isEmpty || window.confirm(t('designer.toolbar.replaceConfirm'));

  const onFile = async (file: File | undefined): Promise<void> => {
    if (file === undefined) return;
    const result = await readDocumentFile(file);
    if (!result.ok) {
      window.alert(result.error);
      return;
    }
    if (confirmReplace()) store.getState().openDocument(result.doc);
  };

  const exportSvg = (): void => {
    const exported = renderSvg(doc);
    if (exported === undefined) return window.alert(t('designer.toolbar.nothingToExport'));
    downloadText(`${safeFileName(doc.meta.name)}.svg`, exported.svg, 'image/svg+xml');
  };

  const exportPng = async (): Promise<void> => {
    const blob = await renderPng(doc);
    if (blob === undefined) return window.alert(t('designer.toolbar.imageFailed'));
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${safeFileName(doc.meta.name)}.png`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const state = (): ReturnType<typeof useDesignerStore.getState> => store.getState();

  return (
    <div className="designer-toolbar panel" role="toolbar" aria-label={t('designer.toolbar.label')}>
      <div
        className="btn-group btn-group-sm"
        role="group"
        aria-label={t('designer.toolbar.group.tool')}
      >
        <ToolButton
          label={t('designer.toolbar.tool.select')}
          icon="cursor"
          pressed={tool === 'select'}
          onClick={() => state().setTool('select')}
        />
        <ToolButton
          label={t('designer.toolbar.tool.wire')}
          icon="bezier2"
          pressed={tool === 'wire'}
          onClick={() => state().setTool('wire')}
        />
        <ToolButton
          label={t('designer.toolbar.tool.pan')}
          icon="arrows-move"
          pressed={tool === 'pan'}
          onClick={() => state().setTool('pan')}
        />
      </div>

      <div
        className="btn-group btn-group-sm"
        role="group"
        aria-label={t('designer.toolbar.group.history')}
      >
        <ToolButton
          label={t('designer.toolbar.undo')}
          icon="arrow-counterclockwise"
          disabled={!canUndo(session.history)}
          onClick={() => state().undo()}
        />
        <ToolButton
          label={t('designer.toolbar.redo')}
          icon="arrow-clockwise"
          disabled={!canRedo(session.history)}
          onClick={() => state().redo()}
        />
      </div>

      <div
        className="btn-group btn-group-sm"
        role="group"
        aria-label={t('designer.toolbar.group.edit')}
      >
        <ToolButton
          label={t('designer.toolbar.cut')}
          icon="scissors"
          disabled={!hasSelection}
          onClick={() => state().cutSelection()}
        />
        <ToolButton
          label={t('designer.toolbar.copy')}
          icon="copy"
          disabled={!hasSelection}
          onClick={() => state().copySelection()}
        />
        <ToolButton
          label={t('designer.toolbar.paste')}
          icon="clipboard"
          disabled={session.clipboard === null}
          onClick={() => state().paste()}
        />
        <ToolButton
          label={t('designer.toolbar.delete')}
          icon="trash"
          disabled={!hasSelection}
          onClick={() => state().deleteSelection()}
        />
      </div>

      <div
        className="btn-group btn-group-sm"
        role="group"
        aria-label={t('designer.toolbar.group.orientation')}
      >
        <ToolButton
          label={t('designer.toolbar.rotate')}
          icon="arrow-repeat"
          disabled={session.selection.componentIds.length === 0}
          onClick={() => state().rotateSelection()}
        />
        <ToolButton
          label={t('designer.toolbar.flip')}
          icon="symmetry-vertical"
          disabled={session.selection.componentIds.length === 0}
          onClick={() => state().flipSelection('h')}
        />
      </div>

      <div
        className="btn-group btn-group-sm"
        role="group"
        aria-label={t('designer.toolbar.group.view')}
      >
        <ToolButton
          label={t('designer.toolbar.zoomOut')}
          icon="zoom-out"
          onClick={() => state().setViewport(zoomAround(viewport, 0.8, viewCentre()))}
        />
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary"
          onClick={fit}
          // The name starts with the zoom shown on the button, so voice control can say what it sees.
          aria-label={t('designer.toolbar.fit', { zoom: Math.round(viewport.zoom * 100) })}
          title={t('designer.toolbar.fitTitle')}
        >
          {Math.round(viewport.zoom * 100)}%
        </button>
        <ToolButton
          label={t('designer.toolbar.zoomIn')}
          icon="zoom-in"
          onClick={() => state().setViewport(zoomAround(viewport, 1.25, viewCentre()))}
        />
      </div>

      <div
        className="btn-group btn-group-sm"
        role="group"
        aria-label={t('designer.toolbar.group.file')}
      >
        <ToolButton
          label={t('designer.toolbar.new')}
          icon="file-earmark-plus"
          onClick={() => confirmReplace() && state().newCircuit()}
        />
        <ToolButton
          label={t('designer.toolbar.open')}
          icon="folder2-open"
          onClick={() => fileInput.current?.click()}
        />
        <ToolButton
          label={t('designer.toolbar.download')}
          icon="download"
          onClick={() => downloadDocument(doc)}
        />
        <ToolButton
          label={t('designer.toolbar.exportSvg')}
          icon="filetype-svg"
          onClick={exportSvg}
        />
        <ToolButton
          label={t('designer.toolbar.exportPng')}
          icon="image"
          onClick={() => void exportPng()}
        />
      </div>
      <input
        ref={fileInput}
        type="file"
        accept="application/json,.json"
        className="visually-hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          void onFile(event.target.files?.[0]);
          event.target.value = '';
        }}
      />

      <div>
        <label className="visually-hidden" htmlFor="example-select">
          {t('designer.toolbar.exampleLabel')}
        </label>
        <select
          id="example-select"
          className="form-select form-select-sm"
          value=""
          onChange={(event) => {
            if (event.target.value !== '' && confirmReplace())
              state().openSample(event.target.value);
          }}
        >
          <option value="">{t('designer.toolbar.examplePlaceholder')}</option>
          {SAMPLES.map((sample) => (
            <option key={sample.key} value={sample.key}>
              {sample.label}
            </option>
          ))}
        </select>
      </div>

      {projectControls}

      <span
        className="designer-toolbar__status text-secondary small"
        role="status"
        aria-live="polite"
      >
        {statusText}
      </span>
    </div>
  );
}

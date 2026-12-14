import { currentDocument } from '@eee/circuit-engine';
import { useCallback, useEffect, useRef } from 'react';
import { BottomPanel } from '../features/designer/components/BottomPanel';
import { Canvas } from '../features/designer/components/Canvas';
import { Palette } from '../features/designer/components/Palette';
import { PropertyEditor } from '../features/designer/components/PropertyEditor';
import { Toolbar } from '../features/designer/components/Toolbar';
import '../features/designer/components/designer.css';
import { useAutosave } from '../features/designer/hooks/useAutosave';
import { useCompiled } from '../features/designer/hooks/useCompiled';
import { useDesignerShortcuts } from '../features/designer/hooks/useDesignerShortcuts';
import { fitViewport, useDesignerStore } from '../features/designer/store/designerStore';

/** Circuit designer: library, canvas, properties, and the problems drawer (docs/06 section 3). */
export function DesignerPage() {
  const doc = useDesignerStore((s) => currentDocument(s.session));
  const error = useDesignerStore((s) => s.session.error);
  const clearError = useDesignerStore((s) => s.clearError);
  const compiled = useCompiled(doc);
  const autosave = useAutosave(doc);
  const canvasArea = useRef<HTMLDivElement>(null);

  const fit = useCallback((): void => {
    const box = canvasArea.current?.getBoundingClientRect();
    if (box === undefined) return;
    const state = useDesignerStore.getState();
    state.setViewport(
      fitViewport(currentDocument(state.session), { width: box.width, height: box.height }),
    );
  }, []);

  const viewCentre = useCallback((): { x: number; y: number } => {
    const box = canvasArea.current?.getBoundingClientRect();
    return { x: (box?.width ?? 0) / 2, y: (box?.height ?? 0) / 2 };
  }, []);

  useDesignerShortcuts({ fit, viewCentre });

  // Show the whole circuit when the page opens and whenever a different circuit is loaded.
  useEffect(() => {
    fit();
  }, [doc.id, fit]);

  return (
    <div className="designer">
      <h1 className="visually-hidden">Circuit Designer: {doc.meta.name}</h1>
      <div className="designer__toolbar">
        <Toolbar
          saveStatus={autosave.status}
          saveError={autosave.error}
          fit={fit}
          viewCentre={viewCentre}
        />
      </div>
      <div className="designer__palette">
        <Palette />
      </div>
      <div className="designer__canvas" ref={canvasArea}>
        <Canvas flags={compiled.flags} />
        {error !== null && (
          <div
            className="alert alert-warning alert-dismissible position-absolute bottom-0 start-0 m-2 py-1 pe-5 small"
            role="alert"
          >
            {error}
            <button
              type="button"
              className="btn-close"
              aria-label="Dismiss message"
              onClick={clearError}
            />
          </div>
        )}
      </div>
      <div className="designer__props">
        <PropertyEditor />
      </div>
      <div className="designer__bottom">
        <BottomPanel compiled={compiled} />
      </div>
    </div>
  );
}

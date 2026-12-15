import { currentDocument } from '@eee/circuit-engine';
import type { DCSolved, Hit } from '@eee/circuit-engine';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../i18n';
import type { MessageKey } from '../i18n';
import { AnalysisPanel } from '../features/analysis/components/AnalysisPanel';
import '../features/analysis/components/analysis.css';
import { buildAnnotations } from '../features/analysis/logic/annotations';
import { pickValue } from '../features/analysis/logic/picking';
import { useAnalysisStore } from '../features/analysis/store/analysisStore';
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
import {
  ProjectBanner,
  ProjectControls,
  useDesignerProject,
} from '../features/projects/components/DesignerProject';
import { NotesPanel } from '../features/notes/NotesPanel';
import { useCloudAutosave } from '../features/projects/hooks/useCloudAutosave';
import {
  CLOUD_STATUS_TEXT,
  useCloudProjectStore,
} from '../features/projects/store/cloudProjectStore';

const LOCAL_STATUS_TEXT = {
  saved: 'designer.status.localSaved',
  saving: 'designer.status.saving',
  error: 'designer.status.error',
} as const satisfies Record<string, MessageKey>;

const TAB_LABEL = {
  properties: 'designer.page.properties',
  analysis: 'designer.page.analysis',
  notes: 'designer.page.notes',
} as const satisfies Record<string, MessageKey>;

/** Circuit designer: library, canvas, properties, and the problems drawer (docs/06 section 3). */
export function DesignerPage() {
  const t = useT();
  const doc = useDesignerStore((s) => currentDocument(s.session));
  const error = useDesignerStore((s) => s.session.error);
  const clearError = useDesignerStore((s) => s.clearError);
  const compiled = useCompiled(doc);
  const project = useDesignerProject();
  // A circuit from the account saves to the server; the browser's own circuit saves to the browser.
  const autosave = useAutosave(doc, 800, project.mode === 'local');
  useCloudAutosave(doc);
  const cloudStatus = useCloudProjectStore((s) => s.status);
  const statusText =
    project.mode === 'cloud'
      ? t(CLOUD_STATUS_TEXT[cloudStatus])
      : project.mode === 'loading'
        ? t('designer.status.opening')
        : project.mode === 'unavailable'
          ? t('designer.status.notOpened')
          : (autosave.error ?? t(LOCAL_STATUS_TEXT[autosave.status]));
  const canvasArea = useRef<HTMLDivElement>(null);
  const [rightTab, setRightTab] = useState<'properties' | 'analysis' | 'notes'>('properties');
  const cloudProject = useCloudProjectStore((s) => s.project);
  const outcome = useAnalysisStore((s) => s.outcome);
  const ranOn = useAnalysisStore((s) => s.ranOn);
  const highlight = useAnalysisStore((s) => s.highlight);
  const picking = useAnalysisStore((s) => s.picking);
  const showAnnotations = useAnalysisStore((s) => s.showAnnotations);

  // Result labels on the drawing, only while the result still belongs to this exact drawing.
  const annotations = useMemo(() => {
    if (
      !showAnnotations ||
      outcome?.kind !== 'dc' ||
      outcome.result.status !== 'ok' ||
      ranOn !== doc ||
      compiled.source !== doc
    )
      return undefined;
    return buildAnnotations(doc, compiled.terminalNodes, outcome.result as DCSolved);
  }, [showAnnotations, outcome, ranOn, doc, compiled]);

  // While the analysis panel waits for a pick, a click on the canvas gives it a value.
  const onPick = useCallback(
    (hit: Hit | undefined): boolean => {
      const state = useAnalysisStore.getState();
      if (state.picking === null) return false;
      const value = pickValue(doc, compiled, state.picking, hit);
      if (value !== undefined) {
        state.setField(state.picking.key, value);
        state.stopPicking();
      }
      return true;
    },
    [doc, compiled],
  );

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
      <h1 className="visually-hidden">{t('designer.page.title', { name: doc.meta.name })}</h1>
      <div className="designer__toolbar">
        <Toolbar
          statusText={statusText}
          fit={fit}
          viewCentre={viewCentre}
          projectControls={<ProjectControls mode={project.mode} doc={doc} />}
        />
      </div>
      <div className="designer__palette">
        <Palette />
      </div>
      <div className="designer__canvas" ref={canvasArea}>
        <div className="designer__banner">
          <ProjectBanner mode={project.mode} problem={project.problem} />
        </div>
        <Canvas
          flags={compiled.flags}
          highlight={highlight}
          annotations={annotations}
          onPick={onPick}
        />
        {picking !== null && (
          <div className="canvas__pick-hint alert alert-info py-1 small" role="status">
            {t('designer.page.pickHint', {
              what: t(
                picking.kind === 'node' ? 'designer.page.pickNode' : 'designer.page.pickPart',
              ),
              label: picking.label,
            })}
          </div>
        )}
        {error !== null && (
          <div
            className="alert alert-warning alert-dismissible position-absolute bottom-0 start-0 m-2 py-1 pe-5 small"
            role="alert"
          >
            {error}
            <button
              type="button"
              className="btn-close"
              aria-label={t('designer.page.dismiss')}
              onClick={clearError}
            />
          </div>
        )}
      </div>
      <div className="designer__props">
        <div className="nav nav-tabs mb-2" role="tablist" aria-label={t('designer.page.sidePanel')}>
          {(cloudProject === null
            ? (['properties', 'analysis'] as const)
            : (['properties', 'analysis', 'notes'] as const)
          ).map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={rightTab === tab}
              className={`nav-link${rightTab === tab ? ' active' : ''}`}
              onClick={() => setRightTab(tab)}
            >
              {t(TAB_LABEL[tab])}
            </button>
          ))}
        </div>
        {rightTab === 'properties' ? (
          <PropertyEditor />
        ) : rightTab === 'notes' && cloudProject !== null ? (
          <NotesPanel scope={{ projectId: cloudProject.id }} />
        ) : (
          <AnalysisPanel circuit={compiled.circuit} document={doc} />
        )}
      </div>
      <div className="designer__bottom">
        <BottomPanel compiled={compiled} onShowAnalysis={() => setRightTab('analysis')} />
      </div>
    </div>
  );
}

import { currentDocument } from '@eee/circuit-engine';
import type { SchematicDocument } from '@eee/circuit-engine';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useTextPrompt } from '../../../components/common/TextPrompt';
import { useT } from '../../../i18n';
import { api, errorMessage } from '../../../services/apiClient';
import { useAuthStore } from '../../../stores/authStore';
import { loadStoredDocument, newDocument } from '../../designer/services/documentStorage';
import { useDesignerStore } from '../../designer/store/designerStore';
import { useCloudProjectStore } from '../store/cloudProjectStore';
import { versionPrompt } from '../prompts';

export type DesignerMode = 'local' | 'loading' | 'cloud' | 'unavailable';

/** Put a document in the designer and tell the autosave that this is what the server has. */
function showInDesigner(document: SchematicDocument): void {
  const designer = useDesignerStore.getState();
  designer.openDocument(document);
  useCloudProjectStore.getState().adopt(currentDocument(useDesignerStore.getState().session));
}

/**
 * `/designer?project=<id>` opens a project from the user's account; `/designer` alone is the circuit kept in this
 * browser. Switching between the two swaps the document in the designer.
 */
export function useDesignerProject(): { mode: DesignerMode; problem: string | null } {
  const t = useT();
  const [params] = useSearchParams();
  const projectId = params.get('project');
  const status = useAuthStore((s) => s.status);
  const openId = useCloudProjectStore((s) => s.project?.id ?? null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (projectId === null) {
      setProblem(null);
      if (useCloudProjectStore.getState().project !== null) {
        useCloudProjectStore.getState().close();
        useDesignerStore.getState().openDocument(loadStoredDocument() ?? newDocument());
      }
      return undefined;
    }
    if (status === 'unknown') return undefined;
    if (status === 'signedOut') {
      setProblem(t('designer.project.signInToOpen'));
      return undefined;
    }
    if (openId === projectId) return undefined;
    const controller = new AbortController();
    setProblem(null);
    api
      .getProject(projectId, controller.signal)
      .then((detail) => {
        useCloudProjectStore.getState().open(detail);
        showInDesigner(detail.draft);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setProblem(t('designer.project.openFailed', { reason: errorMessage(error) }));
      });
    return () => controller.abort();
    // `t` changes only with the language, which does not re-open a project.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, status, openId]);

  if (projectId === null) return { mode: 'local', problem: null };
  if (problem !== null) return { mode: 'unavailable', problem };
  // Loading ends when the project is open in the store. A loading flag cleared in `finally` would stay set, because
  // opening the project re-runs the effect, whose cleanup aborts the finished request first.
  if (openId !== projectId) return { mode: 'loading', problem: null };
  return { mode: 'cloud', problem: null };
}

/** Toolbar controls: save the browser's circuit to the account, or keep a version of the open project. */
export function ProjectControls({ mode, doc }: { mode: DesignerMode; doc: SchematicDocument }) {
  const t = useT();
  const status = useAuthStore((s) => s.status);
  const project = useCloudProjectStore((s) => s.project);
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [ask, promptDialog] = useTextPrompt();

  if (mode === 'cloud' && project !== null) {
    const keepVersion = async (): Promise<void> => {
      const label = await ask(versionPrompt(t));
      if (label === null) return;
      setBusy(true);
      try {
        await useCloudProjectStore.getState().saveVersion(label);
        setMessage(t('designer.project.versionKept'));
      } catch (error) {
        setMessage(error instanceof Error ? error.message : errorMessage(error));
      } finally {
        setBusy(false);
      }
    };
    return (
      <div className="d-flex align-items-center gap-2">
        <Link
          to="/projects"
          className="small text-truncate"
          style={{ maxWidth: '14rem' }}
          title={t('designer.project.openProjects')}
        >
          <i className="bi bi-cloud-check" aria-hidden="true" /> {project.name}
        </Link>
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary"
          disabled={busy}
          onClick={() => void keepVersion()}
        >
          <i className="bi bi-bookmark-plus" aria-hidden="true" />{' '}
          {t('designer.project.keepVersion')}
        </button>
        {message !== null && (
          <span className="small text-secondary" role="status">
            {message}
          </span>
        )}
        {promptDialog}
      </div>
    );
  }

  if (mode !== 'local') return null;
  if (status !== 'signedIn') {
    return (
      <Link to="/signin?next=%2Fdesigner" className="small">
        {t('designer.project.signInToSave')}
      </Link>
    );
  }
  const saveToAccount = async (): Promise<void> => {
    setBusy(true);
    setMessage(null);
    try {
      const created = await api.createProject({ name: doc.meta.name, document: doc });
      useCloudProjectStore.getState().open(created);
      useCloudProjectStore.getState().adopt(doc);
      void navigate(`/designer?project=${created.id}`, { replace: true });
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="d-flex align-items-center gap-2">
      <button
        type="button"
        className="btn btn-sm btn-outline-primary"
        disabled={busy}
        onClick={() => void saveToAccount()}
      >
        <i className="bi bi-cloud-upload" aria-hidden="true" />{' '}
        {t('designer.project.saveToAccount')}
      </button>
      {message !== null && (
        <span className="small text-danger" role="alert">
          {message}
        </span>
      )}
    </div>
  );
}

/** What to do when the project was saved somewhere else, or when saving fails. */
export function ProjectBanner({ mode, problem }: { mode: DesignerMode; problem: string | null }) {
  const t = useT();
  const signedOut = useAuthStore((s) => s.status === 'signedOut');
  const status = useCloudProjectStore((s) => s.status);
  const error = useCloudProjectStore((s) => s.error);
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  if (problem !== null) {
    return (
      <div className="alert alert-warning py-2 small m-2" role="alert">
        {problem}{' '}
        {signedOut ? (
          <Link
            to={`/signin?next=${encodeURIComponent(window.location.pathname + window.location.search)}`}
          >
            {t('shell.signIn')}
          </Link>
        ) : (
          <Link to="/projects">{t('designer.project.goToProjects')}</Link>
        )}
      </div>
    );
  }
  if (mode !== 'cloud') return null;

  const act = async (action: () => Promise<void>): Promise<void> => {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };

  if (status === 'conflict') {
    return (
      <div className="alert alert-warning py-2 small m-2" role="alert">
        <strong>{t('designer.project.conflictTitle')}</strong> {t('designer.project.conflictBody')}
        <div className="d-flex flex-wrap gap-2 mt-2">
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={busy}
            onClick={() => void act(() => useCloudProjectStore.getState().keepMine())}
          >
            {t('designer.project.keepMine')}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary"
            disabled={busy}
            onClick={() =>
              void act(async () => {
                if (!window.confirm(t('designer.project.loadConfirm'))) return;
                const theirs = await useCloudProjectStore.getState().takeTheirs();
                if (theirs !== null) showInDesigner(theirs);
              })
            }
          >
            {t('designer.project.loadSaved')}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary"
            disabled={busy}
            onClick={() =>
              void act(async () => {
                const copy = await useCloudProjectStore.getState().saveAsCopy();
                if (copy !== null) {
                  useCloudProjectStore
                    .getState()
                    .adopt(currentDocument(useDesignerStore.getState().session));
                  void navigate(`/designer?project=${copy.id}`, { replace: true });
                }
              })
            }
          >
            {t('designer.project.saveCopy')}
          </button>
        </div>
      </div>
    );
  }
  if (status === 'error' && error !== null) {
    return (
      <div className="alert alert-danger py-2 small m-2" role="alert">
        {error}
      </div>
    );
  }
  return null;
}

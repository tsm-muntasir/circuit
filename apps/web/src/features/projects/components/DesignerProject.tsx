import { currentDocument } from '@eee/circuit-engine';
import type { SchematicDocument } from '@eee/circuit-engine';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useTextPrompt } from '../../../components/common/TextPrompt';
import { api, errorMessage } from '../../../services/apiClient';
import { useAuthStore } from '../../../stores/authStore';
import { loadStoredDocument, newDocument } from '../../designer/services/documentStorage';
import { useDesignerStore } from '../../designer/store/designerStore';
import { useCloudProjectStore } from '../store/cloudProjectStore';
import { VERSION_PROMPT } from '../prompts';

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
      setProblem('Sign in to open this project.');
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
        setProblem(`This project could not be opened. ${errorMessage(error)}`);
      });
    return () => controller.abort();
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
  const status = useAuthStore((s) => s.status);
  const project = useCloudProjectStore((s) => s.project);
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [ask, promptDialog] = useTextPrompt();

  if (mode === 'cloud' && project !== null) {
    const keepVersion = async (): Promise<void> => {
      const label = await ask(VERSION_PROMPT);
      if (label === null) return;
      setBusy(true);
      try {
        await useCloudProjectStore.getState().saveVersion(label);
        setMessage('Version kept.');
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
          title="Open My Projects"
        >
          <i className="bi bi-cloud-check" aria-hidden="true" /> {project.name}
        </Link>
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary"
          disabled={busy}
          onClick={() => void keepVersion()}
        >
          <i className="bi bi-bookmark-plus" aria-hidden="true" /> Keep a version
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
        Sign in to save to your account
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
        <i className="bi bi-cloud-upload" aria-hidden="true" /> Save to my account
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
  const status = useCloudProjectStore((s) => s.status);
  const error = useCloudProjectStore((s) => s.error);
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  if (problem !== null) {
    return (
      <div className="alert alert-warning py-2 small m-2" role="alert">
        {problem}{' '}
        {problem.startsWith('Sign in') ? (
          <Link
            to={`/signin?next=${encodeURIComponent(window.location.pathname + window.location.search)}`}
          >
            Sign in
          </Link>
        ) : (
          <Link to="/projects">Go to My Projects</Link>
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
        <strong>This project was changed somewhere else</strong> (another tab or device) since you
        opened it. Nothing has been overwritten. Choose what to keep:
        <div className="d-flex flex-wrap gap-2 mt-2">
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={busy}
            onClick={() => void act(() => useCloudProjectStore.getState().keepMine())}
          >
            Keep my version
          </button>
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary"
            disabled={busy}
            onClick={() =>
              void act(async () => {
                if (!window.confirm('Your changes here will be lost. Load the saved version?'))
                  return;
                const theirs = await useCloudProjectStore.getState().takeTheirs();
                if (theirs !== null) showInDesigner(theirs);
              })
            }
          >
            Load the saved version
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
            Save mine as a copy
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

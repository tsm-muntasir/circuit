import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useT } from '../i18n';
import { api, errorMessage } from '../services/apiClient';
import { useAuthStore } from '../stores/authStore';
import { BenchCanvas } from '../features/virtual-lab/bench/BenchCanvas';
import { AccountBar } from '../features/virtual-lab/panels/AccountBar';
import { ConsolePanel } from '../features/virtual-lab/panels/ConsolePanel';
import { ConnectionsPanel } from '../features/virtual-lab/panels/ConnectionsPanel';
import { ObjectsPanel } from '../features/virtual-lab/panels/ObjectsPanel';
import { PropertiesPanel } from '../features/virtual-lab/panels/PropertiesPanel';
import { SessionsPanel } from '../features/virtual-lab/panels/SessionsPanel';
import { Toolbar } from '../features/virtual-lab/panels/Toolbar';
import { Tray } from '../features/virtual-lab/panels/Tray';
import { loadLocalBench } from '../features/virtual-lab/state/persistence';
import { useBenchStore } from '../features/virtual-lab/state/benchStore';
import { useAccountAutosave, useLocalAutosave } from '../features/virtual-lab/state/sync';
import '../features/virtual-lab/virtual-lab.css';

type LeftTab = 'library' | 'benches';
type BottomTab = 'console' | 'objects' | 'connections';

const BOTTOM_TAB_LABEL = {
  console: 'vlab.page.console',
  objects: 'vlab.page.objects',
  connections: 'vlab.page.connections',
} as const;

/**
 * The Virtual Lab bench (docs/virtual-lab/01 section 8). In this release the parts and instruments are mock-ups: they
 * can be put on the bench, moved, turned, named, saved and restored, and they do nothing electrically yet.
 */
export function VirtualLabPage() {
  const t = useT();
  const [params] = useSearchParams();
  const sessionId = params.get('session');
  const authStatus = useAuthStore((s) => s.status);
  const name = useBenchStore((s) => s.history.present.meta.name);
  const openId = useBenchStore((s) => s.session?.id ?? null);
  const [leftTab, setLeftTab] = useState<LeftTab>('library');
  const [bottomTab, setBottomTab] = useState<BottomTab>('console');
  const [problem, setProblem] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);

  useLocalAutosave();
  useAccountAutosave();

  // The bench kept in this browser, when the page is opened without a saved session.
  useEffect(() => {
    const state = useBenchStore.getState();
    if (sessionId !== null || state.started) return;
    state.markStarted();
    const stored = loadLocalBench();
    if (stored !== null && state.session === null && !state.localDirty) state.load(stored, null);
  }, [sessionId]);

  // A saved session named in the address.
  useEffect(() => {
    if (sessionId === null) {
      setProblem(null);
      return undefined;
    }
    if (authStatus === 'unknown') return undefined;
    if (authStatus === 'signedOut') {
      setProblem(t('vlab.page.signInToOpen'));
      return undefined;
    }
    if (openId === sessionId) return undefined;
    const controller = new AbortController();
    setProblem(null);
    setOpening(true);
    api
      .getLabSession(sessionId, controller.signal)
      .then((detail) => {
        useBenchStore
          .getState()
          .load(detail.document, { id: detail.id, revision: detail.revision });
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted)
          setProblem(t('vlab.page.openFailed', { reason: errorMessage(caught) }));
      })
      .finally(() => {
        if (!controller.signal.aborted) setOpening(false);
      });
    return () => controller.abort();
    // `t` changes only with the language, which does not open another session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, authStatus, openId]);

  return (
    <div className="vlab">
      <h1 className="visually-hidden">{t('vlab.page.title', { name })}</h1>
      <div className="vlab__toolbar">
        <Toolbar>
          <AccountBar />
        </Toolbar>
      </div>
      <div className="vlab__left panel">
        <div className="nav nav-tabs mb-2" role="tablist" aria-label={t('vlab.page.leftTabs')}>
          {(['library', 'benches'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              id={`vlab-left-${tab}`}
              aria-selected={leftTab === tab}
              aria-controls={`vlab-left-panel-${tab}`}
              className={`nav-link${leftTab === tab ? ' active' : ''}`}
              onClick={() => setLeftTab(tab)}
            >
              {t(tab === 'library' ? 'vlab.page.library' : 'vlab.page.benches')}
            </button>
          ))}
        </div>
        <div
          id={`vlab-left-panel-${leftTab}`}
          role="tabpanel"
          aria-labelledby={`vlab-left-${leftTab}`}
        >
          {leftTab === 'library' ? <Tray /> : <SessionsPanel />}
        </div>
      </div>
      <div className="vlab__canvas">
        {problem !== null && (
          <div className="alert alert-warning py-2 small m-2 vlab__banner" role="alert">
            {problem}{' '}
            {authStatus === 'signedOut' && (
              <Link
                to={`/signin?next=${encodeURIComponent(window.location.pathname + window.location.search)}`}
              >
                {t('shell.signIn')}
              </Link>
            )}
          </div>
        )}
        {opening && (
          <div className="vlab__banner small m-2 text-secondary" role="status">
            {t('vlab.page.opening')}
          </div>
        )}
        <BenchCanvas />
      </div>
      <div className="vlab__right">
        <PropertiesPanel />
      </div>
      <div className="vlab__bottom panel">
        <div className="nav nav-tabs" role="tablist" aria-label={t('vlab.page.bottomTabs')}>
          {(['console', 'objects', 'connections'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              id={`vlab-bottom-${tab}`}
              aria-selected={bottomTab === tab}
              aria-controls={`vlab-bottom-panel-${tab}`}
              className={`nav-link${bottomTab === tab ? ' active' : ''}`}
              onClick={() => setBottomTab(tab)}
            >
              {t(BOTTOM_TAB_LABEL[tab])}
            </button>
          ))}
        </div>
        <div
          id={`vlab-bottom-panel-${bottomTab}`}
          role="tabpanel"
          aria-labelledby={`vlab-bottom-${bottomTab}`}
          className="pt-2"
        >
          {bottomTab === 'console' && <ConsolePanel />}
          {bottomTab === 'objects' && <ObjectsPanel />}
          {bottomTab === 'connections' && <ConnectionsPanel />}
        </div>
      </div>
    </div>
  );
}

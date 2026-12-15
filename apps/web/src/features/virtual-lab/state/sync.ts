import { useEffect } from 'react';
import { ApiError, NetworkError, api, conflictRevision } from '../../../services/apiClient';
import { useAuthStore } from '../../../stores/authStore';
import { useBenchStore } from './benchStore';
import { saveLocalBench } from './persistence';

const LOCAL_DELAY_MS = 600;
const ACCOUNT_DELAY_MS = 1500;

/** Keep the bench in this browser while it is not saved to an account. */
export function useLocalAutosave(): void {
  const doc = useBenchStore((s) => s.history.present);
  const dirty = useBenchStore((s) => s.localDirty);
  const session = useBenchStore((s) => s.session);
  useEffect(() => {
    if (!dirty || session !== null) return undefined;
    const timer = window.setTimeout(() => {
      if (saveLocalBench(doc)) useBenchStore.getState().markLocalSaved();
    }, LOCAL_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [doc, dirty, session]);
}

/**
 * Save a bench that belongs to an account. The revision the server last gave is sent in `If-Match`. If the bench was
 * saved somewhere else since, nothing is overwritten: the status becomes `conflict` and the person chooses.
 */
export function useAccountAutosave(): void {
  const status = useBenchStore((s) => s.accountStatus);
  const session = useBenchStore((s) => s.session);
  const doc = useBenchStore((s) => s.history.present);
  const signedIn = useAuthStore((s) => s.status === 'signedIn');

  useEffect(() => {
    if (session === null || !signedIn || status !== 'pending') return undefined;
    const timer = window.setTimeout(() => {
      void saveNow();
    }, ACCOUNT_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [session, signedIn, status, doc]);

  // After going offline, try again when the browser says it is back.
  useEffect(() => {
    if (status !== 'offline') return undefined;
    const retry = (): void => useBenchStore.getState().setAccountStatus('pending');
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [status]);
}

/** Write the bench to the account now. Safe to call twice: the second call finds nothing to do. */
export async function saveNow(): Promise<void> {
  const store = useBenchStore.getState();
  const { session } = store;
  if (session === null) return;
  const saving = store.history.present;
  store.setAccountStatus('saving');
  try {
    const saved = await api.saveLabDocument(session.id, session.revision, saving);
    const after = useBenchStore.getState();
    after.setSession({ id: session.id, revision: saved.revision });
    // A change made while the save was on its way is still waiting.
    after.setAccountStatus(after.history.present === saving ? 'saved' : 'pending');
  } catch (error) {
    const current = conflictRevision(error);
    if (current !== undefined) useBenchStore.getState().setAccountStatus('conflict', current);
    else if (error instanceof NetworkError) useBenchStore.getState().setAccountStatus('offline');
    else if (error instanceof ApiError || error instanceof Error)
      useBenchStore.getState().setAccountStatus('error');
  }
}

/** Put this browser's bench in the account as a new session, and keep saving it there. */
export async function saveToAccount(): Promise<boolean> {
  const store = useBenchStore.getState();
  try {
    const created = await api.createLabSession({
      name: store.history.present.meta.name,
      document: store.history.present,
    });
    useBenchStore.getState().setSession({ id: created.id, revision: created.revision });
    useBenchStore.getState().setAccountStatus('saved');
    return true;
  } catch {
    useBenchStore.getState().setAccountStatus('error');
    return false;
  }
}

/** After a conflict: keep this version, saving over the one on the server. */
export async function keepMine(): Promise<void> {
  const store = useBenchStore.getState();
  if (store.session === null || store.conflictRevision === null) return;
  store.setSession({ id: store.session.id, revision: store.conflictRevision });
  await saveNow();
}

/** After a conflict: take what the server has, and drop this version. */
export async function loadTheirs(): Promise<void> {
  const store = useBenchStore.getState();
  if (store.session === null) return;
  const detail = await api.getLabSession(store.session.id);
  useBenchStore.getState().load(detail.document, { id: detail.id, revision: detail.revision });
}

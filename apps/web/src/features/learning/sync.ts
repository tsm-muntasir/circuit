import { useEffect } from 'react';
import { api } from '../../services/apiClient';
import { useAuthStore } from '../../stores/authStore';
import { useProgressStore } from './store/progressStore';

/**
 * Keeps the lessons marked as read in step with the account while the user is signed in. On sign-in the two lists
 * are merged (a lesson read on either side counts as read), then each change here is sent to the server. Signed out,
 * progress stays in this browser as before.
 */
export function useProgressSync(): void {
  const status = useAuthStore((s) => s.status);

  useEffect(() => {
    if (status !== 'signedIn') return undefined;
    let cancelled = false;
    let merging = true;

    void (async () => {
      try {
        const server = await api.progress();
        if (cancelled) return;
        const done = new Set(
          server.filter((p) => p.status === 'completed').map((p) => p.lessonSlug),
        );
        const local = useProgressStore.getState().completedLessons;
        await Promise.all(
          local
            .filter((slug) => !done.has(slug))
            .map((slug) => api.updateProgress(slug, 'completed').catch(() => undefined)),
        );
        if (cancelled) return;
        useProgressStore.setState({ completedLessons: [...new Set([...local, ...done])].sort() });
      } catch {
        // Offline or signed out meanwhile: the browser's list stays as it is.
      } finally {
        merging = false;
      }
    })();

    const unsubscribe = useProgressStore.subscribe((state, previous) => {
      if (merging) return;
      const before = new Set(previous.completedLessons);
      const after = new Set(state.completedLessons);
      for (const slug of after)
        if (!before.has(slug)) void api.updateProgress(slug, 'completed').catch(() => undefined);
      for (const slug of before)
        if (!after.has(slug)) void api.updateProgress(slug, 'in_progress').catch(() => undefined);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [status]);
}

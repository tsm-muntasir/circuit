import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useT } from '../../../i18n';
import { useAuthStore } from '../../../stores/authStore';

/** Shows its children only to a signed-in user. Others are sent to sign in, and come back afterwards. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const t = useT();
  const status = useAuthStore((s) => s.status);
  const location = useLocation();
  if (status === 'unknown') {
    return (
      <p className="text-secondary" role="status">
        <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />
        {t('auth.checking')}
      </p>
    );
  }
  if (status === 'signedOut') {
    return (
      <Navigate
        to={`/signin?next=${encodeURIComponent(location.pathname + location.search)}`}
        replace
      />
    );
  }
  return <>{children}</>;
}

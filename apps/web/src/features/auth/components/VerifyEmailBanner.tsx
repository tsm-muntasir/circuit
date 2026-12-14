import { useState } from 'react';
import { useT } from '../../../i18n';
import { api } from '../../../services/apiClient';
import { useAuthStore } from '../../../stores/authStore';

const DISMISSED_KEY = 'eee.verifyBannerDismissed';

/**
 * A bar under the top bar for a signed-in user whose e-mail address is not confirmed yet. It offers to send the
 * link again, and can be put away for the rest of the visit. Nothing is blocked while the address is unconfirmed.
 */
export function VerifyEmailBanner() {
  const t = useT();
  const user = useAuthStore((s) => s.user);
  const status = useAuthStore((s) => s.status);
  const [dismissed, setDismissed] = useState(() => {
    try {
      return window.sessionStorage.getItem(DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (status !== 'signedIn' || user === null || user.emailVerified || dismissed) return null;

  const send = (): void => {
    setBusy(true);
    api
      .sendVerification()
      .then(() => setMessage(t('verify.sent', { email: user.email })))
      .catch(() => setMessage(t('verify.sendFailed')))
      .finally(() => setBusy(false));
  };
  const dismiss = (): void => {
    setDismissed(true);
    try {
      window.sessionStorage.setItem(DISMISSED_KEY, '1');
    } catch {
      // It reappears on the next page load.
    }
  };

  return (
    <div
      className="alert alert-info d-flex flex-wrap align-items-center gap-2 py-1 px-3 mb-0 rounded-0 small"
      role="region"
      aria-label={t('settings.email.title')}
    >
      <span className="me-auto" role="status">
        {message ?? t('verify.banner')}
      </span>
      {message === null && (
        <button
          type="button"
          className="btn btn-sm btn-outline-primary"
          disabled={busy}
          onClick={send}
        >
          {t('verify.send')}
        </button>
      )}
      <button type="button" className="btn btn-sm btn-link" onClick={dismiss}>
        {t('verify.dismiss')}
      </button>
    </div>
  );
}

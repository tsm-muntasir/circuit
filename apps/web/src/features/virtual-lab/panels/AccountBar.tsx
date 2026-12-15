import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useT } from '../../../i18n';
import type { MessageKey } from '../../../i18n';
import { useAuthStore } from '../../../stores/authStore';
import { useBenchStore } from '../state/benchStore';
import type { AccountStatus } from '../state/benchStore';
import { keepMine, loadTheirs, saveToAccount } from '../state/sync';

const STATUS_KEY: Record<Exclude<AccountStatus, 'none'>, MessageKey> = {
  saved: 'vlab.save.saved',
  pending: 'vlab.save.pending',
  saving: 'vlab.save.saving',
  conflict: 'vlab.save.conflict',
  offline: 'vlab.save.offline',
  error: 'vlab.save.error',
};

/** Where this bench is kept: in this browser, or in the signed-in person's account. */
export function AccountBar() {
  const t = useT();
  const navigate = useNavigate();
  const signedIn = useAuthStore((s) => s.status === 'signedIn');
  const status = useBenchStore((s) => s.accountStatus);
  const session = useBenchStore((s) => s.session);
  const [busy, setBusy] = useState(false);

  if (session === null) {
    return (
      <div className="vlab-account d-flex align-items-center gap-2">
        <span className="small text-secondary" role="status">
          {status === 'error' ? t('vlab.save.error') : t('vlab.save.local')}
        </span>
        {signedIn ? (
          <button
            type="button"
            className="btn btn-sm btn-outline-primary"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void saveToAccount()
                .then((ok) => {
                  const id = useBenchStore.getState().session?.id;
                  if (ok && id !== undefined)
                    void navigate(`/virtual-lab?session=${id}`, { replace: true });
                })
                .finally(() => setBusy(false));
            }}
          >
            <i className="bi bi-cloud-upload" aria-hidden="true" /> {t('vlab.save.toAccount')}
          </button>
        ) : (
          <Link to="/signin?next=%2Fvirtual-lab" className="small">
            {t('vlab.save.signIn')}
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className="vlab-account d-flex align-items-center gap-2">
      <span className="small text-secondary" role="status">
        {status === 'none' ? t('vlab.save.saved') : t(STATUS_KEY[status])}
      </span>
      {status === 'conflict' && (
        <div
          className="alert alert-warning py-1 px-2 mb-0 small d-flex align-items-center gap-2"
          role="alert"
        >
          <span>{t('vlab.save.conflictBody')}</span>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void keepMine().finally(() => setBusy(false));
            }}
          >
            {t('vlab.save.keepMine')}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary"
            disabled={busy}
            onClick={() => {
              if (!window.confirm(t('vlab.save.loadConfirm'))) return;
              setBusy(true);
              void loadTheirs().finally(() => setBusy(false));
            }}
          >
            {t('vlab.save.loadSaved')}
          </button>
        </div>
      )}
    </div>
  );
}

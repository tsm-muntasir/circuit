import { PASSWORD_MIN_LENGTH } from '@eee/schemas';
import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { useT } from '../../../i18n';
import { api, errorMessage } from '../../../services/apiClient';
import { useAuthStore } from '../../../stores/authStore';
import { AuthForm } from './AuthForm';
import './auth.css';

/** Where to go after signing in: a path inside the app only, never another site (an open redirect). */
export function safeNext(value: string | null): string {
  return value !== null &&
    value.startsWith('/') &&
    !value.startsWith('//') &&
    !value.startsWith('/\\')
    ? value
    : '/';
}

const withNext = (path: string, next: string): string =>
  `${path}${next === '/' ? '' : `?next=${encodeURIComponent(next)}`}`;

export function SignInPage() {
  const t = useT();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const status = useAuthStore((s) => s.status);
  const signIn = useAuthStore((s) => s.signIn);
  const next = safeNext(params.get('next'));
  if (status === 'signedIn') return <Navigate to={next} replace />;
  return (
    <AuthForm
      title={t('auth.signIn.title')}
      submitLabel={t('auth.signIn.submit')}
      fields={[
        { name: 'email', label: t('auth.email'), type: 'email', autoComplete: 'email' },
        {
          name: 'password',
          label: t('auth.password'),
          type: 'password',
          autoComplete: 'current-password',
        },
      ]}
      validate={(v) => ({
        ...(v['email']!.trim() === '' && { email: t('auth.signIn.needEmail') }),
        ...(v['password'] === '' && { password: t('auth.signIn.needPassword') }),
      })}
      onSubmit={async (v) => {
        await signIn(v['email']!, v['password']!);
        void navigate(next, { replace: true });
      }}
      footer={
        <>
          <p className="mb-2">
            <Link to="/forgot-password">{t('auth.signIn.forgot')}</Link>
          </p>
          {t('auth.signIn.noAccount')}{' '}
          <Link to={withNext('/register', next)}>{t('auth.signIn.create')}</Link>.{' '}
          {t('auth.signIn.withoutAccount')}
        </>
      }
    />
  );
}

export function RegisterPage() {
  const t = useT();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const status = useAuthStore((s) => s.status);
  const register = useAuthStore((s) => s.register);
  const next = safeNext(params.get('next'));
  if (status === 'signedIn') return <Navigate to={next} replace />;
  return (
    <AuthForm
      title={t('auth.register.title')}
      submitLabel={t('auth.register.submit')}
      fields={[
        { name: 'displayName', label: t('auth.name'), type: 'text', autoComplete: 'name' },
        { name: 'email', label: t('auth.email'), type: 'email', autoComplete: 'email' },
        {
          name: 'password',
          label: t('auth.password'),
          type: 'password',
          autoComplete: 'new-password',
          hint: t('auth.register.passwordHint', { min: PASSWORD_MIN_LENGTH }),
        },
      ]}
      validate={(v) => ({
        ...(v['displayName']!.trim() === '' && { displayName: t('auth.register.needName') }),
        ...(v['email']!.trim() === '' && { email: t('auth.signIn.needEmail') }),
        ...(v['password']!.length < PASSWORD_MIN_LENGTH && {
          password: t('auth.register.passwordShort', { min: PASSWORD_MIN_LENGTH }),
        }),
      })}
      onSubmit={async (v) => {
        await register(v['email']!, v['password']!, v['displayName']!);
        void navigate(next, { replace: true });
      }}
      footer={
        <>
          {t('auth.register.haveAccount')}{' '}
          <Link to={withNext('/signin', next)}>{t('auth.signIn.title')}</Link>.
        </>
      }
    />
  );
}

/** Ask for a reset link. The answer is the same for every address, so this page cannot be used to find accounts. */
export function ForgotPasswordPage() {
  const t = useT();
  const [sentTo, setSentTo] = useState<string | null>(null);
  if (sentTo !== null) {
    return (
      <section className="panel auth" aria-labelledby="forgot-sent-title">
        <h1 id="forgot-sent-title" className="h4 mb-3">
          {t('forgot.sent.title')}
        </h1>
        <p role="status">{t('forgot.sent.body', { email: sentTo })}</p>
        <Link to="/signin">{t('forgot.back')}</Link>
      </section>
    );
  }
  return (
    <AuthForm
      title={t('forgot.title')}
      submitLabel={t('forgot.submit')}
      intro={t('forgot.intro')}
      fields={[{ name: 'email', label: t('auth.email'), type: 'email', autoComplete: 'email' }]}
      validate={(v): Record<string, string> =>
        v['email']!.trim() === '' ? { email: t('auth.signIn.needEmail') } : {}
      }
      onSubmit={async (v) => {
        await api.forgotPassword(v['email']!.trim());
        setSentTo(v['email']!.trim());
      }}
      footer={<Link to="/signin">{t('forgot.back')}</Link>}
    />
  );
}

/** Choose a new password with the link from the e-mail. The link's token is in the address, not in a field. */
export function ResetPasswordPage() {
  const t = useT();
  const [params] = useSearchParams();
  const token = params.get('token');
  const [done, setDone] = useState(false);
  if (token === null || token === '') {
    return (
      <section className="panel auth" aria-labelledby="reset-missing-title">
        <h1 id="reset-missing-title" className="h4 mb-3">
          {t('reset.title')}
        </h1>
        <p role="alert">{t('reset.missing')}</p>
        <Link to="/forgot-password">{t('reset.askAgain')}</Link>
      </section>
    );
  }
  if (done) {
    return (
      <section className="panel auth" aria-labelledby="reset-done-title">
        <h1 id="reset-done-title" className="h4 mb-3">
          {t('reset.done.title')}
        </h1>
        <p role="status">{t('reset.done.body')}</p>
        <Link to="/signin" className="btn btn-primary">
          {t('auth.signIn.submit')}
        </Link>
      </section>
    );
  }
  return (
    <AuthForm
      title={t('reset.title')}
      submitLabel={t('reset.submit')}
      fields={[
        {
          name: 'password',
          label: t('reset.newPassword'),
          type: 'password',
          autoComplete: 'new-password',
          hint: t('auth.register.passwordHint', { min: PASSWORD_MIN_LENGTH }),
        },
      ]}
      validate={(v): Record<string, string> =>
        v['password']!.length < PASSWORD_MIN_LENGTH
          ? { password: t('auth.register.passwordShort', { min: PASSWORD_MIN_LENGTH }) }
          : {}
      }
      onSubmit={async (v) => {
        await api.resetPassword(token, v['password']!);
        setDone(true);
      }}
      footer={<Link to="/forgot-password">{t('reset.askAgain')}</Link>}
    />
  );
}

/** Confirm the address with the link from the e-mail, as soon as the page opens. */
export function VerifyEmailPage() {
  const t = useT();
  const [params] = useSearchParams();
  const token = params.get('token');
  const [state, setState] = useState<'working' | 'done' | 'failed'>(
    token === null || token === '' ? 'failed' : 'working',
  );
  const [problem, setProblem] = useState<string | null>(null);
  // Strict mode runs effects twice in development; the link may be used only once.
  const started = useRef(false);
  useEffect(() => {
    if (token === null || token === '' || started.current) return;
    started.current = true;
    api
      .verifyEmail(token)
      .then(() => {
        setState('done');
        // A signed-in user's banner should go away without a reload.
        if (useAuthStore.getState().status === 'signedIn') {
          void api.me().then((user) => useAuthStore.getState().setUser(user));
        }
      })
      .catch((caught: unknown) => {
        setState('failed');
        setProblem(errorMessage(caught));
      });
  }, [token]);
  return (
    <section className="panel auth" aria-labelledby="verify-title">
      <h1 id="verify-title" className="h4 mb-3">
        {t('verify.title')}
      </h1>
      {state === 'working' && (
        <p role="status">
          <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />
          {t('verify.working')}
        </p>
      )}
      {state === 'done' && <p role="status">{t('verify.done')}</p>}
      {state === 'failed' && (
        <p role="alert">
          {token === null || token === '' ? t('verify.missing') : (problem ?? t('verify.failed'))}
        </p>
      )}
      <Link to="/" className="btn btn-outline-primary">
        {t('verify.continue')}
      </Link>
    </section>
  );
}

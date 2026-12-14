import { PASSWORD_MIN_LENGTH } from '@eee/schemas';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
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

export function SignInPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const status = useAuthStore((s) => s.status);
  const signIn = useAuthStore((s) => s.signIn);
  const next = safeNext(params.get('next'));
  if (status === 'signedIn') return <Navigate to={next} replace />;
  return (
    <AuthForm
      title="Sign in"
      submitLabel="Sign in"
      fields={[
        { name: 'email', label: 'E-mail address', type: 'email', autoComplete: 'email' },
        { name: 'password', label: 'Password', type: 'password', autoComplete: 'current-password' },
      ]}
      validate={(v) => ({
        ...(v['email']!.trim() === '' && { email: 'Enter your e-mail address.' }),
        ...(v['password'] === '' && { password: 'Enter your password.' }),
      })}
      onSubmit={async (v) => {
        await signIn(v['email']!, v['password']!);
        void navigate(next, { replace: true });
      }}
      footer={
        <>
          No account yet?{' '}
          <Link to={`/register${next === '/' ? '' : `?next=${encodeURIComponent(next)}`}`}>
            Create one
          </Link>
          . Everything except saving projects and progress works without one.
        </>
      }
    />
  );
}

export function RegisterPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const status = useAuthStore((s) => s.status);
  const register = useAuthStore((s) => s.register);
  const next = safeNext(params.get('next'));
  if (status === 'signedIn') return <Navigate to={next} replace />;
  return (
    <AuthForm
      title="Create an account"
      submitLabel="Create account"
      fields={[
        { name: 'displayName', label: 'Your name', type: 'text', autoComplete: 'name' },
        { name: 'email', label: 'E-mail address', type: 'email', autoComplete: 'email' },
        {
          name: 'password',
          label: 'Password',
          type: 'password',
          autoComplete: 'new-password',
          hint: `At least ${PASSWORD_MIN_LENGTH} characters. A few unrelated words make a strong, memorable password.`,
        },
      ]}
      validate={(v) => ({
        ...(v['displayName']!.trim() === '' && { displayName: 'Enter a name.' }),
        ...(v['email']!.trim() === '' && { email: 'Enter your e-mail address.' }),
        ...(v['password']!.length < PASSWORD_MIN_LENGTH && {
          password: `Use at least ${PASSWORD_MIN_LENGTH} characters.`,
        }),
      })}
      onSubmit={async (v) => {
        await register(v['email']!, v['password']!, v['displayName']!);
        void navigate(next, { replace: true });
      }}
      footer={
        <>
          Already have an account?{' '}
          <Link to={`/signin${next === '/' ? '' : `?next=${encodeURIComponent(next)}`}`}>
            Sign in
          </Link>
          .
        </>
      }
    />
  );
}

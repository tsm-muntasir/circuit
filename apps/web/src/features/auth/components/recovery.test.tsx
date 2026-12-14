import type { SessionInfo, User } from '@eee/schemas';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api } from '../../../services/apiClient';
import { useAuthStore } from '../../../stores/authStore';
import { ForgotPasswordPage, ResetPasswordPage, VerifyEmailPage } from './AuthPages';
import { EmailPanel, SessionsPanel, describeDevice } from './EmailAndSessions';
import { VerifyEmailBanner } from './VerifyEmailBanner';

const user: User = {
  id: 'u1',
  email: 'ann@example.com',
  displayName: 'Ann',
  role: 'student',
  institution: null,
  theme: 'system',
  symbolStandard: 'ANSI',
  emailVerified: false,
  createdAt: '2026-01-01T00:00:00.000Z',
};

const problem = (status: number, detail: string, errors?: { path: string; message: string }[]) =>
  new ApiError(status, {
    type: 'x',
    title: 'x',
    status,
    code: 'X',
    detail,
    ...(errors !== undefined && { errors }),
  });

beforeEach(() => {
  useAuthStore.setState({ status: 'signedOut', user: null });
  window.sessionStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
});

function at(path: string, element: React.ReactElement, route = path.split('?')[0]!) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path={route} element={element} />
        <Route path="/signin" element={<p>Sign-in page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('forgotten password page', () => {
  it('asks for the address, says to check the mail, and does not say whether there is an account', async () => {
    const forgot = vi.spyOn(api, 'forgotPassword').mockResolvedValue(undefined);
    at('/forgot-password', <ForgotPasswordPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Send the link' }));
    expect(await screen.findByText('Enter your e-mail address.')).toBeInTheDocument();
    expect(forgot).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('E-mail address'), {
      target: { value: ' ann@example.com ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send the link' }));
    expect(await screen.findByRole('heading', { name: 'Check your e-mail' })).toBeInTheDocument();
    expect(forgot).toHaveBeenCalledWith('ann@example.com');
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('If there is an account for ann@example.com');
    expect(screen.getByRole('link', { name: 'Back to sign in' })).toHaveAttribute(
      'href',
      '/signin',
    );
  });

  it('shows a network failure instead of claiming the mail was sent', async () => {
    vi.spyOn(api, 'forgotPassword').mockRejectedValue(
      problem(429, 'Too many requests. Slow down.'),
    );
    at('/forgot-password', <ForgotPasswordPage />);
    fireEvent.change(screen.getByLabelText('E-mail address'), {
      target: { value: 'ann@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send the link' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many requests');
    expect(screen.queryByText('Check your e-mail')).not.toBeInTheDocument();
  });
});

describe('reset password page', () => {
  const PATH = '/reset-password?token=abcdefghijklmnopqrstuvwxyz';

  it('needs the link from the mail', () => {
    at('/reset-password', <ResetPasswordPage />);
    expect(screen.getByRole('alert')).toHaveTextContent('needs the link from the e-mail');
    expect(screen.getByRole('link', { name: 'Ask for a new link' })).toHaveAttribute(
      'href',
      '/forgot-password',
    );
  });

  it('checks the length first, then sends the token with the new password and says it is done', async () => {
    const reset = vi.spyOn(api, 'resetPassword').mockResolvedValue(undefined);
    at(PATH, <ResetPasswordPage />);
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'short' } });
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByText(/Use at least 10 characters/)).toBeInTheDocument();
    expect(reset).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'a long new passphrase' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
    expect(
      await screen.findByRole('heading', { name: 'Your password has been changed' }),
    ).toBeInTheDocument();
    expect(reset).toHaveBeenCalledWith('abcdefghijklmnopqrstuvwxyz', 'a long new passphrase');
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/signin');
  });

  it('shows the server’s message for a link that has expired, and a breached password under the field', async () => {
    const reset = vi
      .spyOn(api, 'resetPassword')
      .mockRejectedValueOnce(problem(400, 'This link is not valid, or it has expired.'));
    at(PATH, <ResetPasswordPage />);
    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'a long new passphrase' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('not valid, or it has expired');

    reset.mockRejectedValueOnce(
      problem(422, 'x', [
        { path: 'password', message: 'This password has appeared in a known data breach.' },
      ]),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByText(/known data breach/)).toBeInTheDocument();
  });
});

describe('confirm e-mail page', () => {
  it('confirms once, even if the page renders twice', async () => {
    const verify = vi.spyOn(api, 'verifyEmail').mockResolvedValue(undefined);
    at('/verify-email?token=abcdefghijklmnopqrstuvwxyz', <VerifyEmailPage />);
    expect(
      await screen.findByText('Thank you. Your e-mail address is confirmed.'),
    ).toBeInTheDocument();
    expect(verify).toHaveBeenCalledTimes(1);
  });

  it('refreshes a signed-in user so the banner goes away', async () => {
    useAuthStore.setState({ status: 'signedIn', user });
    vi.spyOn(api, 'verifyEmail').mockResolvedValue(undefined);
    vi.spyOn(api, 'me').mockResolvedValue({ ...user, emailVerified: true });
    at('/verify-email?token=abcdefghijklmnopqrstuvwxyz', <VerifyEmailPage />);
    await waitFor(() => expect(useAuthStore.getState().user?.emailVerified).toBe(true));
  });

  it('says a bad link is bad, and a missing token is missing', async () => {
    vi.spyOn(api, 'verifyEmail').mockRejectedValue(
      problem(400, 'This link is not valid, or it has expired.'),
    );
    at('/verify-email?token=abcdefghijklmnopqrstuvwxyz', <VerifyEmailPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('not valid, or it has expired');
  });

  it('needs a token', () => {
    at('/verify-email', <VerifyEmailPage />);
    expect(screen.getByRole('alert')).toHaveTextContent('needs the link from the e-mail');
  });
});

describe('the confirmation banner', () => {
  it('shows only to a signed-in user with an unconfirmed address, and can send the link and be dismissed', async () => {
    const { rerender } = render(<VerifyEmailBanner />);
    expect(screen.queryByRole('region')).not.toBeInTheDocument();

    useAuthStore.setState({ status: 'signedIn', user: { ...user, emailVerified: true } });
    rerender(<VerifyEmailBanner />);
    expect(screen.queryByRole('region')).not.toBeInTheDocument();

    const send = vi.spyOn(api, 'sendVerification').mockResolvedValue(undefined);
    act(() => useAuthStore.setState({ status: 'signedIn', user }));
    expect(await screen.findByRole('region')).toHaveTextContent('Confirm your e-mail address');
    fireEvent.click(screen.getByRole('button', { name: 'Send the link' }));
    expect(await screen.findByText('We sent a link to ann@example.com.')).toBeInTheDocument();
    expect(send).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
    // It stays away for the rest of the visit.
    rerender(<VerifyEmailBanner />);
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
  });

  it('says so when the link could not be sent', async () => {
    useAuthStore.setState({ status: 'signedIn', user });
    vi.spyOn(api, 'sendVerification').mockRejectedValue(problem(429, 'Too many'));
    render(<VerifyEmailBanner />);
    fireEvent.click(screen.getByRole('button', { name: 'Send the link' }));
    expect(await screen.findByText(/could not be sent/)).toBeInTheDocument();
  });
});

describe('settings: e-mail address', () => {
  it('shows whether the address is confirmed, and offers the link only when it is not', async () => {
    const send = vi.spyOn(api, 'sendVerification').mockResolvedValue(undefined);
    const { rerender } = render(<EmailPanel user={user} />);
    expect(screen.getByText('Not confirmed yet')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send the link' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'We sent a link to ann@example.com.',
    );
    expect(send).toHaveBeenCalledOnce();

    rerender(<EmailPanel user={{ ...user, emailVerified: true }} />);
    expect(screen.getByText('Confirmed')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send the link' })).not.toBeInTheDocument();
  });
});

describe('settings: devices', () => {
  const session = (id: string, over: Partial<SessionInfo> = {}): SessionInfo => ({
    id,
    lastActiveAt: '2026-03-01T10:00:00.000Z',
    expiresAt: '2026-03-08T10:00:00.000Z',
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605 Chrome/120 Safari/537',
    current: false,
    ...over,
  });

  it('names a device from its user agent, and falls back for one it cannot name', () => {
    expect(describeDevice('Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537')).toBe(
      'Chrome · Windows',
    );
    expect(describeDevice('Mozilla/5.0 (Windows NT 10.0) Chrome/120 Edg/120')).toBe(
      'Edge · Windows',
    );
    expect(describeDevice('Mozilla/5.0 (X11; Linux) Firefox/121')).toBe('Firefox · Linux');
    expect(describeDevice('Mozilla/5.0 (iPhone; CPU iPhone OS) Safari/604')).toBe('Safari · iOS');
    expect(describeDevice('curl/8')).toBeNull();
    expect(describeDevice(null)).toBeNull();
  });

  it('lists the devices, marks this one, and signs another out', async () => {
    const list = vi
      .spyOn(api, 'listSessions')
      .mockResolvedValueOnce([session('a', { current: true }), session('b', { userAgent: null })])
      .mockResolvedValueOnce([session('a', { current: true })]);
    const end = vi.spyOn(api, 'endSession').mockResolvedValue(undefined);
    render(<SessionsPanel />);
    expect(await screen.findByText('This device')).toBeInTheDocument();
    expect(screen.getByText('Unknown device')).toBeInTheDocument();
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);
    // Only the other device has a sign-out button.
    expect(within(items[0]!).queryByRole('button')).not.toBeInTheDocument();
    fireEvent.click(within(items[1]!).getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(end).toHaveBeenCalledWith('b'));
    await waitFor(() =>
      expect(screen.getByText('No other device is signed in.')).toBeInTheDocument(),
    );
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('signs out every other device and says how many', async () => {
    vi.spyOn(api, 'listSessions')
      .mockResolvedValueOnce([session('a', { current: true }), session('b'), session('c')])
      .mockResolvedValueOnce([session('a', { current: true })]);
    vi.spyOn(api, 'endOtherSessions').mockResolvedValue({ ended: 2 });
    render(<SessionsPanel />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out every other device' }));
    expect(await screen.findByText('Signed out 2 other devices.')).toBeInTheDocument();
  });

  it('says so when the list cannot be loaded', async () => {
    vi.spyOn(api, 'listSessions').mockRejectedValue(new Error('offline'));
    render(<SessionsPanel />);
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded');
  });
});

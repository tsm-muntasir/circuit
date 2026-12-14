import type { User } from '@eee/schemas';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DashboardPage } from '../../../pages/DashboardPage';
import { ApiError, api } from '../../../services/apiClient';
import { useAuthStore } from '../../../stores/authStore';
import { useThemeStore } from '../../../stores/themeStore';
import { SettingsPage } from './SettingsPage';

const user: User = {
  id: 'u1',
  email: 'ann@example.com',
  displayName: 'Ann',
  role: 'student',
  institution: null,
  theme: 'system',
  symbolStandard: 'ANSI',
  emailVerified: true,
  createdAt: '2026-01-01T00:00:00.000Z',
};

beforeEach(() => {
  useAuthStore.setState({ status: 'signedIn', user });
  vi.spyOn(api, 'health').mockRejectedValue(new Error('offline'));
  vi.spyOn(api, 'ready').mockRejectedValue(new Error('offline'));
  vi.spyOn(api, 'version').mockRejectedValue(new Error('offline'));
  vi.spyOn(api, 'listSessions').mockResolvedValue([]);
});
afterEach(() => {
  vi.restoreAllMocks();
});

function renderSettings() {
  return render(
    <MemoryRouter initialEntries={['/settings']}>
      <Routes>
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/" element={<p>Home</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('Settings', () => {
  it('saves the profile and applies the theme', async () => {
    const update = vi
      .spyOn(api, 'updateProfile')
      .mockResolvedValue({ ...user, displayName: 'Ann Lee', theme: 'dark' });
    renderSettings();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Ann Lee' } });
    fireEvent.change(screen.getByLabelText('Theme'), { target: { value: 'dark' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save profile' }));
    });
    expect(update).toHaveBeenCalledWith({
      displayName: 'Ann Lee',
      institution: null,
      theme: 'dark',
      symbolStandard: 'ANSI',
    });
    expect(screen.getByText('Saved.')).toBeInTheDocument();
    expect(useAuthStore.getState().user?.displayName).toBe('Ann Lee');
    expect(useThemeStore.getState().preference).toBe('dark');
  });

  it('changes the password, and shows a wrong current password under its own wording', async () => {
    const change = vi
      .spyOn(api, 'changePassword')
      .mockRejectedValueOnce(
        new ApiError(422, {
          type: 't',
          title: 'Validation failed',
          status: 422,
          code: 'VALIDATION_FAILED',
          errors: [{ path: 'currentPassword', message: 'This is not your current password.' }],
        }),
      )
      .mockResolvedValueOnce({ accessToken: 't2', expiresIn: 900, user });
    renderSettings();
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'wrong' } });
    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'a brand new passphrase' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
    });
    expect(screen.getByRole('alert')).toHaveTextContent('This is not your current password.');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
    });
    expect(change).toHaveBeenCalledTimes(2);
    expect(screen.getByText(/signed out everywhere else/)).toBeInTheDocument();
  });

  it('refuses a new password that is too short without sending it', async () => {
    const change = vi.spyOn(api, 'changePassword');
    renderSettings();
    fireEvent.change(screen.getByLabelText('Current password'), {
      target: { value: 'whatever it is' },
    });
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'short' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
    });
    expect(change).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('at least 10 characters');
  });

  it('downloads the account data', async () => {
    const exported = vi
      .spyOn(api, 'exportAccount')
      .mockResolvedValue({ format: 'eee-circuit-studio/account-export' });
    const createUrl = vi.fn(() => 'blob:x');
    Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: vi.fn() });
    renderSettings();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Download my data/ }));
    });
    expect(exported).toHaveBeenCalled();
    expect(createUrl).toHaveBeenCalled();
  });

  it('deletes the account only after the password is given, then signs out', async () => {
    const remove = vi.spyOn(api, 'deleteAccount').mockResolvedValue(undefined);
    renderSettings();
    expect(screen.queryByLabelText('Enter your password to confirm')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete my account…' }));
    fireEvent.change(screen.getByLabelText('Enter your password to confirm'), {
      target: { value: 'correct horse battery' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Delete my account' }));
    });
    expect(remove).toHaveBeenCalledWith('correct horse battery');
    await waitFor(() => expect(screen.getByText('Home')).toBeInTheDocument());
    expect(useAuthStore.getState().status).toBe('signedOut');
  });
});

describe('Dashboard', () => {
  it('invites a signed-out visitor to sign in, and shows the quick actions', () => {
    useAuthStore.setState({ status: 'signedOut', user: null });
    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/signin');
    expect(screen.getByRole('link', { name: /Solve a circuit/ })).toHaveAttribute(
      'href',
      '/solver',
    );
    expect(screen.getByRole('heading', { name: 'Learning progress' })).toBeInTheDocument();
  });

  it('greets a signed-in user and lists the recent projects', async () => {
    vi.spyOn(api, 'listProjects').mockResolvedValue({
      data: [
        {
          id: 'p1',
          name: 'Divider',
          description: null,
          folderId: null,
          isFavorite: false,
          draftRevision: 3,
          componentCount: 5,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-02-01T00:00:00.000Z',
          deletedAt: null,
        },
      ],
      page: 1,
      pageSize: 5,
      total: 7,
    });
    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Welcome back, Ann');
    expect(await screen.findByRole('link', { name: 'Divider' })).toHaveAttribute(
      'href',
      '/designer?project=p1',
    );
    expect(screen.getByRole('link', { name: /All 7 projects/ })).toBeInTheDocument();
  });
});

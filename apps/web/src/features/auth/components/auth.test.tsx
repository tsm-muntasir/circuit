import type { User } from '@eee/schemas';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../../app/App';
import { ApiError, api } from '../../../services/apiClient';
import { useAuthStore } from '../../../stores/authStore';
import { useThemeStore } from '../../../stores/themeStore';
import { RegisterPage, SignInPage, safeNext } from './AuthPages';
import { RequireAuth } from './RequireAuth';

const user: User = {
  id: 'u1',
  email: 'ann@example.com',
  displayName: 'Ann Lee',
  role: 'student',
  institution: null,
  theme: 'dark',
  symbolStandard: 'ANSI',
  emailVerified: true,
  createdAt: '2026-01-01T00:00:00.000Z',
};
const session = { accessToken: 't', expiresIn: 900, user };

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname + location.search}</p>;
}

function renderRoutes(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/signin" element={<SignInPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route
          path="/projects"
          element={
            <RequireAuth>
              <p>Secret projects</p>
            </RequireAuth>
          }
        />
        <Route path="*" element={<Where />} />
      </Routes>
      <Where />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  useAuthStore.setState({ status: 'signedOut', user: null });
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('safeNext', () => {
  it('allows paths inside the app and nothing else', () => {
    expect(safeNext('/projects?x=1')).toBe('/projects?x=1');
    expect(safeNext(null)).toBe('/');
    expect(safeNext('//evil.example')).toBe('/');
    expect(safeNext('/\\evil.example')).toBe('/');
    expect(safeNext('https://evil.example')).toBe('/');
    expect(safeNext('javascript:alert(1)')).toBe('/');
  });
});

describe('sign in', () => {
  it('signs in, applies the account theme, and goes where the user was headed', async () => {
    const login = vi.spyOn(api, 'login').mockResolvedValue(session);
    renderRoutes('/signin?next=%2Fprojects');
    fireEvent.change(screen.getByLabelText('E-mail address'), {
      target: { value: 'ann@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'correct horse battery' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    });
    expect(login).toHaveBeenCalledWith('ann@example.com', 'correct horse battery');
    await waitFor(() => expect(screen.getAllByTestId('where')[0]).toHaveTextContent('/projects'));
    expect(screen.getByText('Secret projects')).toBeInTheDocument();
    expect(useAuthStore.getState().status).toBe('signedIn');
    expect(useThemeStore.getState().preference).toBe('dark');
  });

  it('shows the server message for wrong details and stays on the page', async () => {
    vi.spyOn(api, 'login').mockRejectedValue(
      new ApiError(401, {
        type: 't',
        title: 'Unauthorized',
        status: 401,
        code: 'INVALID_CREDENTIALS',
        detail: 'The e-mail address or password is not right.',
      }),
    );
    renderRoutes('/signin');
    fireEvent.change(screen.getByLabelText('E-mail address'), {
      target: { value: 'ann@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrong' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The e-mail address or password is not right.',
    );
    expect(useAuthStore.getState().status).toBe('signedOut');
  });

  it('asks for the missing fields before sending anything', async () => {
    const login = vi.spyOn(api, 'login');
    renderRoutes('/signin');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    });
    expect(screen.getByText('Enter your e-mail address.')).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true');
    expect(login).not.toHaveBeenCalled();
  });
});

describe('register', () => {
  it('checks the password length in the browser', async () => {
    const register = vi.spyOn(api, 'register');
    renderRoutes('/register');
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Ann' } });
    fireEvent.change(screen.getByLabelText('E-mail address'), {
      target: { value: 'ann@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'short' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    });
    expect(screen.getByText('Use at least 10 characters.')).toBeInTheDocument();
    expect(register).not.toHaveBeenCalled();
  });

  it('puts the server field errors under their fields', async () => {
    vi.spyOn(api, 'register').mockRejectedValue(
      new ApiError(422, {
        type: 't',
        title: 'Validation failed',
        status: 422,
        code: 'VALIDATION_FAILED',
        errors: [{ path: 'email', message: 'Enter a valid e-mail address.' }],
      }),
    );
    renderRoutes('/register');
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Ann' } });
    fireEvent.change(screen.getByLabelText('E-mail address'), { target: { value: 'ann@' } });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'long enough password' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    });
    expect(screen.getByText('Enter a valid e-mail address.')).toBeInTheDocument();
    expect(screen.getByLabelText('E-mail address')).toHaveAttribute('aria-invalid', 'true');
  });

  it('creates the account and signs in', async () => {
    vi.spyOn(api, 'register').mockResolvedValue(session);
    renderRoutes('/register');
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Ann' } });
    fireEvent.change(screen.getByLabelText('E-mail address'), {
      target: { value: 'ann@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'long enough password' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    });
    expect(useAuthStore.getState().user?.displayName).toBe('Ann Lee');
  });
});

describe('pages that need an account', () => {
  it('send a signed-out visitor to sign in, remembering where they were going', () => {
    renderRoutes('/projects');
    expect(screen.getAllByTestId('where')[0]).toHaveTextContent('/signin?next=%2Fprojects');
    expect(screen.queryByText('Secret projects')).not.toBeInTheDocument();
  });

  it('wait while the sign-in is being checked', () => {
    useAuthStore.setState({ status: 'unknown', user: null });
    renderRoutes('/projects');
    expect(screen.getByRole('status')).toHaveTextContent('Checking your sign-in');
  });
});

describe('top bar', () => {
  it('shows a sign-in link when signed out, and the account menu when signed in', async () => {
    vi.spyOn(api, 'health').mockRejectedValue(new Error('offline'));
    vi.spyOn(api, 'ready').mockRejectedValue(new Error('offline'));
    vi.spyOn(api, 'version').mockRejectedValue(new Error('offline'));
    const { unmount } = render(
      <MemoryRouter initialEntries={['/calculators']}>
        <App />
      </MemoryRouter>,
    );
    await waitFor(() => expect(useAuthStore.getState().status).toBe('signedOut'));
    expect(screen.getAllByRole('link', { name: 'Sign in' }).length).toBeGreaterThan(0);
    unmount();

    useAuthStore.setState({ status: 'signedIn', user });
    render(
      <MemoryRouter initialEntries={['/calculators']}>
        <App />
      </MemoryRouter>,
    );
    const menu = screen.getByRole('button', { name: 'Account menu for Ann Lee' });
    fireEvent.click(menu);
    expect(await screen.findByRole('button', { name: 'Sign out' })).toBeInTheDocument();
    const inMenu = screen
      .getAllByRole('link', { name: 'My Projects' })
      .filter((link) => link.classList.contains('dropdown-item'));
    expect(inMenu).toHaveLength(1);
    expect(inMenu[0]).toHaveAttribute('href', '/projects');
  });

  it('signing out ends the session in the app', async () => {
    useAuthStore.setState({ status: 'signedIn', user });
    const logout = vi.spyOn(api, 'logout').mockResolvedValue(undefined);
    render(
      <MemoryRouter initialEntries={['/calculators']}>
        <App />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Account menu for Ann Lee' }));
    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    });
    expect(logout).toHaveBeenCalled();
    expect(useAuthStore.getState().status).toBe('signedOut');
  });
});

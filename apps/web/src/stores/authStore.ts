import type { AuthResponse, User } from '@eee/schemas';
import { create } from 'zustand';
import { api, refreshSession, setAccessToken, setSessionEndedHandler } from '../services/apiClient';
import { useThemeStore } from './themeStore';

export type AuthStatus = 'unknown' | 'signedOut' | 'signedIn';

export interface AuthState {
  /** `unknown` until the app has asked the server whether the refresh cookie still holds a session. */
  status: AuthStatus;
  user: User | null;
  bootstrap: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<User>;
  register: (email: string, password: string, displayName: string) => Promise<User>;
  signOut: () => Promise<void>;
  /** After a profile change or a new session from the server. */
  setUser: (user: User) => void;
  /** The server ended the session (it expired, or the account was signed out elsewhere). */
  sessionEnded: () => void;
}

function apply(session: AuthResponse): User {
  // The account's theme follows the user from device to device.
  useThemeStore.getState().setPreference(session.user.theme);
  return session.user;
}

export const useAuthStore = create<AuthState>()((set, get) => ({
  status: 'unknown',
  user: null,

  bootstrap: async () => {
    if (get().status !== 'unknown') return;
    try {
      const session = await refreshSession();
      if (session === null) set({ status: 'signedOut', user: null });
      else set({ status: 'signedIn', user: apply(session) });
    } catch {
      set({ status: 'signedOut', user: null });
    }
  },
  signIn: async (email, password) => {
    const user = apply(await api.login(email, password));
    set({ status: 'signedIn', user });
    return user;
  },
  register: async (email, password, displayName) => {
    const user = apply(await api.register(email, password, displayName));
    set({ status: 'signedIn', user });
    return user;
  },
  signOut: async () => {
    try {
      await api.logout();
    } catch {
      // Signing out locally does not depend on the server answering.
    }
    setAccessToken(null);
    set({ status: 'signedOut', user: null });
  },
  setUser: (user) => set({ user, status: 'signedIn' }),
  sessionEnded: () => {
    setAccessToken(null);
    if (get().status === 'signedIn') set({ status: 'signedOut', user: null });
  },
}));

setSessionEndedHandler(() => useAuthStore.getState().sessionEnded());

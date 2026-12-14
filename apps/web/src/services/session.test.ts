import { createEmptyDocument } from '@eee/circuit-engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  NetworkError,
  api,
  conflictRevision,
  hasAccessToken,
  refreshSession,
  setAccessToken,
  setSessionEndedHandler,
} from './apiClient';

const user = {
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
const session = (token: string) => ({ accessToken: token, expiresIn: 900, user });
const problem = (status: number, code: string, extra: object = {}) => ({
  type: 't',
  title: 'x',
  status,
  code,
  ...extra,
});

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

/** A fake server: each handler answers one URL. Records every call. */
function server(
  handlers: Record<
    string,
    (call: Call) => { status: number; body?: unknown } | Promise<{ status: number; body?: unknown }>
  >,
) {
  const calls: Call[] = [];
  const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
    const call: Call = {
      url,
      method: init.method ?? 'GET',
      headers: (init.headers ?? {}) as Record<string, string>,
      body: init.body === undefined ? undefined : JSON.parse(init.body as string),
    };
    calls.push(call);
    const pathname = url.split('?')[0]!;
    const handler = Object.entries(handlers).find(([path]) => pathname.endsWith(path))?.[1];
    if (handler === undefined) throw new Error(`unexpected ${url}`);
    const { status, body } = await handler(call);
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  });
  vi.stubGlobal('fetch', fetchMock);
  return calls;
}

let ended = 0;
beforeEach(() => {
  ended = 0;
  setAccessToken(null);
  setSessionEndedHandler(() => {
    ended += 1;
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('signing in and out', () => {
  it('keeps the access token in memory after login, and sends it on account requests', async () => {
    const calls = server({
      '/auth/login': () => ({ status: 200, body: session('token-1') }),
      '/users/me': () => ({ status: 200, body: user }),
    });
    await api.login('ann@example.com', 'pw');
    expect(hasAccessToken()).toBe(true);
    await api.me();
    expect(calls[1]?.headers['Authorization']).toBe('Bearer token-1');
    expect(calls[0]?.headers['Authorization']).toBeUndefined();
  });

  it('forgets the token on logout even when the server does not answer', async () => {
    setAccessToken('token-1');
    server({ '/auth/logout': () => Promise.reject(new TypeError('offline')) });
    await expect(api.logout()).rejects.toThrow();
    expect(hasAccessToken()).toBe(false);
  });

  it('sends the anti-CSRF header with refresh and logout', async () => {
    const calls = server({
      '/auth/refresh': () => ({ status: 200, body: session('t') }),
      '/auth/logout': () => ({ status: 204 }),
    });
    await refreshSession();
    await api.logout();
    expect(calls.map((c) => c.headers['x-requested-with'])).toEqual(['eee-studio', 'eee-studio']);
  });
});

describe('an expired access token', () => {
  it('is refreshed once and the request is repeated with the new token', async () => {
    setAccessToken('old');
    const calls = server({
      '/auth/refresh': () => ({ status: 200, body: session('new') }),
      '/users/me': (call) =>
        call.headers['Authorization'] === 'Bearer new'
          ? { status: 200, body: user }
          : { status: 401, body: problem(401, 'INVALID_TOKEN') },
    });
    await expect(api.me()).resolves.toMatchObject({ email: 'ann@example.com' });
    expect(calls.map((c) => c.url.replace(/^.*\/api\/v1/, ''))).toEqual([
      '/users/me',
      '/auth/refresh',
      '/users/me',
    ]);
    expect(ended).toBe(0);
  });

  it('is refreshed by one request when several calls find it expired at once', async () => {
    setAccessToken('old');
    let release: () => void = () => undefined;
    const calls = server({
      '/auth/refresh': () =>
        new Promise((resolve) => (release = () => resolve({ status: 200, body: session('new') }))),
      '/users/me': (call) =>
        call.headers['Authorization'] === 'Bearer new'
          ? { status: 200, body: user }
          : { status: 401, body: problem(401, 'INVALID_TOKEN') },
    });
    const all = Promise.all([api.me(), api.me(), api.me()]);
    await new Promise((resolve) => setTimeout(resolve, 10));
    release();
    await all;
    expect(calls.filter((c) => c.url.split('?')[0]!.endsWith('/auth/refresh'))).toHaveLength(1);
  });

  it('ends the session when the refresh is refused', async () => {
    setAccessToken('old');
    server({
      '/auth/refresh': () => ({ status: 401, body: problem(401, 'INVALID_SESSION') }),
      '/users/me': () => ({ status: 401, body: problem(401, 'INVALID_TOKEN') }),
    });
    const error = await api.me().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(401);
    expect(ended).toBe(1);
    expect(hasAccessToken()).toBe(false);
  });

  it('does not refresh for a request that is not an account request', async () => {
    const calls = server({
      '/auth/login': () => ({ status: 401, body: problem(401, 'INVALID_CREDENTIALS') }),
    });
    await expect(api.login('a@b.co', 'x')).rejects.toBeInstanceOf(ApiError);
    expect(calls).toHaveLength(1);
    expect(ended).toBe(0);
  });
});

describe('autosave requests', () => {
  it('sends the revision in If-Match, and reads the current revision from a conflict', async () => {
    setAccessToken('t');
    const calls = server({
      '/draft': () => ({
        status: 409,
        body: problem(409, 'REVISION_CONFLICT', { currentRevision: 5 }),
      }),
    });
    const error = await api
      .saveDraft('p1', 3, createEmptyDocument('d', 'D'))
      .catch((e: unknown) => e);
    expect(calls[0]?.headers['If-Match']).toBe('"3"');
    expect(calls[0]?.method).toBe('PUT');
    expect(conflictRevision(error)).toBe(5);
    expect(conflictRevision(new ApiError(404))).toBeUndefined();
    expect(conflictRevision(new Error('x'))).toBeUndefined();
  });

  it('turns a failed connection into a NetworkError', async () => {
    setAccessToken('t');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    await expect(api.listProjects()).rejects.toBeInstanceOf(NetworkError);
  });

  it('builds list queries from the filters it is given, leaving out empty ones', async () => {
    setAccessToken('t');
    const calls = server({
      '/projects': () => ({ status: 200, body: { data: [], page: 1, pageSize: 20, total: 0 } }),
    });
    await api.listProjects({ favorite: true, q: '', sort: 'name' });
    expect(calls[0]?.url).toBe('/api/v1/projects?favorite=true&sort=name');
  });
});

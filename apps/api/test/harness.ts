import request from 'supertest';
import type { Response } from 'supertest';
import { expect } from 'vitest';
import type { AppConfig } from '../src/app';
import { createOutboxMailer } from '../src/mail/mailer';
import { createMemoryStore } from '../src/repositories/memory.store';
import type { PasswordCheck } from '../src/security/breach';
import { buildTestApp } from './helpers';

export const PASSWORD = 'correct horse battery';

/** A running app on an in-memory store, a clock the test controls, and a mailbox. */
export function harness(
  options: { config?: Partial<AppConfig>; passwordCheck?: PasswordCheck } = {},
) {
  const clock = { now: new Date('2026-03-01T10:00:00Z') };
  const store = createMemoryStore(() => clock.now);
  const outbox = createOutboxMailer();
  const app = buildTestApp({
    now: () => clock.now,
    store,
    mailer: outbox,
    ...(options.config !== undefined && { config: options.config }),
    ...(options.passwordCheck !== undefined && { passwordCheck: options.passwordCheck }),
  });

  const refreshCookie = (res: Response): string => {
    const header = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
    const cookie = header.find((c) => c.startsWith('eee_refresh='));
    if (cookie === undefined) throw new Error('no refresh cookie');
    return cookie.split(';')[0]!;
  };

  async function signUp(email = 'ann@example.com', displayName = 'Ann') {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ email, password: PASSWORD, displayName });
    expect(res.status).toBe(201);
    return {
      token: res.body.accessToken as string,
      cookie: refreshCookie(res),
      user: res.body.user as { id: string; email: string; emailVerified: boolean },
    };
  }

  async function signIn(email = 'ann@example.com', password = PASSWORD) {
    const res = await request(app).post('/api/v1/auth/login').send({ email, password });
    return {
      res,
      token: res.body.accessToken as string,
      cookie: res.status === 200 ? refreshCookie(res) : '',
    };
  }

  const as = (token: string, cookie?: string) => {
    const withAuth = (r: request.Test): request.Test => {
      r.set('Authorization', `Bearer ${token}`);
      if (cookie !== undefined) r.set('Cookie', cookie);
      return r;
    };
    return {
      get: (path: string) => withAuth(request(app).get(`/api/v1${path}`)),
      post: (path: string, body?: object) =>
        withAuth(request(app).post(`/api/v1${path}`)).send(body),
      put: (path: string, body?: object) => withAuth(request(app).put(`/api/v1${path}`)).send(body),
      patch: (path: string, body?: object) =>
        withAuth(request(app).patch(`/api/v1${path}`)).send(body),
      delete: (path: string, body?: object) =>
        withAuth(request(app).delete(`/api/v1${path}`)).send(body),
    };
  };

  /** The token in the link of the n-th message to an address. */
  const tokenFrom = (index: number): string => {
    const match = /token=([A-Za-z0-9_-]+)/.exec(outbox.sent[index]?.text ?? '');
    if (match === null) throw new Error(`no link in message ${index}`);
    return match[1]!;
  };

  /** Wait for background mail to arrive. */
  const mailCount = async (count: number): Promise<void> => {
    await expect.poll(() => outbox.sent.length).toBe(count);
  };

  return { app, store, outbox, clock, signUp, signIn, as, tokenFrom, mailCount, refreshCookie };
}

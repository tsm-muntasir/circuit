import { createVoltageDividerDocument, generateProblem, solveProblem } from '@eee/circuit-engine';
import {
  authResponseSchema,
  problemDetailsSchema,
  projectDetailSchema,
  projectPageSchema,
  userSchema,
} from '@eee/schemas';
import request from 'supertest';
import type { Response } from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createMemoryStore } from '../src/repositories/memory.store';
import { buildTestApp } from './helpers';

const PASSWORD = 'correct horse battery';
const CSRF = { 'X-Requested-With': 'eee-studio' };

let clock = new Date('2026-03-01T10:00:00Z');
let app: ReturnType<typeof buildTestApp>;

beforeEach(() => {
  clock = new Date('2026-03-01T10:00:00Z');
  app = buildTestApp({ now: () => clock, store: createMemoryStore(() => clock) });
});

/** The refresh cookie as a browser would send it back, read from a response's Set-Cookie header. */
function refreshCookie(res: Response): string {
  const header = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const cookie = header.find((c) => c.startsWith('eee_refresh='));
  if (cookie === undefined) throw new Error('no refresh cookie');
  return cookie.split(';')[0]!;
}

async function signUp(email = 'ann@example.com') {
  const res = await request(app)
    .post('/api/v1/auth/register')
    .send({ email, password: PASSWORD, displayName: 'Ann' });
  expect(res.status).toBe(201);
  return {
    token: res.body.accessToken as string,
    cookie: refreshCookie(res),
    user: res.body.user as { id: string },
  };
}

const as = (token: string) => ({
  get: (path: string) => request(app).get(`/api/v1${path}`).set('Authorization', `Bearer ${token}`),
  post: (path: string, body?: object) =>
    request(app).post(`/api/v1${path}`).set('Authorization', `Bearer ${token}`).send(body),
  put: (path: string, body?: object) =>
    request(app).put(`/api/v1${path}`).set('Authorization', `Bearer ${token}`).send(body),
  patch: (path: string, body?: object) =>
    request(app).patch(`/api/v1${path}`).set('Authorization', `Bearer ${token}`).send(body),
  delete: (path: string, body?: object) =>
    request(app).delete(`/api/v1${path}`).set('Authorization', `Bearer ${token}`).send(body),
});

describe('POST /auth/register and /auth/login', () => {
  it('registers, answers with a token and the user, and sets a locked-down refresh cookie', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: ' Ann@Example.com ', password: PASSWORD, displayName: 'Ann' });
    expect(res.status).toBe(201);
    const body = authResponseSchema.parse(res.body);
    expect(body.user.email).toBe('ann@example.com');
    expect(body.expiresIn).toBe(900);
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|argon2/);
    const cookie = ([] as string[])
      .concat(res.headers['set-cookie'] ?? [])
      .find((c) => c.startsWith('eee_refresh='))!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('names the field that is wrong, and refuses unknown fields', async () => {
    const short = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'a@b.co', password: 'short', displayName: 'A' });
    expect(short.status).toBe(422);
    expect(short.body.errors[0].path).toBe('password');
    const extra = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'a@b.co', password: PASSWORD, displayName: 'A', role: 'admin' });
    expect(extra.status).toBe(422);
  });

  it('refuses a taken address with 409', async () => {
    await signUp();
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'ann@example.com', password: PASSWORD, displayName: 'Again' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('EMAIL_TAKEN');
  });

  it('logs in, and answers a wrong password and an unknown address the same way', async () => {
    await signUp();
    const ok = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'ann@example.com', password: PASSWORD });
    expect(ok.status).toBe(200);
    expect(refreshCookie(ok)).toMatch(/^eee_refresh=/);
    const wrong = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'ann@example.com', password: 'not-the-password' });
    const unknown = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'nobody@example.com', password: PASSWORD });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.code).toBe('INVALID_CREDENTIALS');
    expect(unknown.body.detail).toBe(wrong.body.detail);
  });

  it('rate limits login per IP', async () => {
    const limited = buildTestApp({ config: { AUTH_LOGIN_RATE_MAX: 2 } });
    const attempt = () =>
      request(limited)
        .post('/api/v1/auth/login')
        .send({ email: 'x@example.com', password: PASSWORD });
    await attempt();
    await attempt();
    const res = await attempt();
    expect(res.status).toBe(429);
    expect(res.headers['retry-after']).toBeDefined();
  });

  it('rate limits registration per IP', async () => {
    const limited = buildTestApp({ config: { AUTH_REGISTER_RATE_MAX: 1 } });
    await request(limited)
      .post('/api/v1/auth/register')
      .send({ email: 'a@example.com', password: PASSWORD, displayName: 'A' });
    const res = await request(limited)
      .post('/api/v1/auth/register')
      .send({ email: 'b@example.com', password: PASSWORD, displayName: 'B' });
    expect(res.status).toBe(429);
  });
});

describe('POST /auth/refresh and /auth/logout', () => {
  it('requires the anti-CSRF header', async () => {
    const { cookie } = await signUp();
    const res = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('CSRF_HEADER_MISSING');
  });

  it('rotates the cookie, and a replaced cookie used later signs the family out', async () => {
    const { cookie } = await signUp();
    const first = await request(app).post('/api/v1/auth/refresh').set(CSRF).set('Cookie', cookie);
    expect(first.status).toBe(200);
    authResponseSchema.parse(first.body);
    const rotated = refreshCookie(first);
    expect(rotated).not.toBe(cookie);

    clock = new Date(clock.getTime() + 60_000);
    const replay = await request(app).post('/api/v1/auth/refresh').set(CSRF).set('Cookie', cookie);
    expect(replay.status).toBe(401);
    expect(String(replay.headers['set-cookie'])).toMatch(/eee_refresh=;/);
    const after = await request(app).post('/api/v1/auth/refresh').set(CSRF).set('Cookie', rotated);
    expect(after.status).toBe(401);
  });

  it('refuses a refresh without a cookie', async () => {
    const res = await request(app).post('/api/v1/auth/refresh').set(CSRF);
    expect(res.status).toBe(401);
  });

  it('logs out: 204, the cookie is cleared, and it no longer refreshes', async () => {
    const { cookie } = await signUp();
    const res = await request(app).post('/api/v1/auth/logout').set(CSRF).set('Cookie', cookie);
    expect(res.status).toBe(204);
    expect(String(res.headers['set-cookie'])).toMatch(
      /eee_refresh=;.*(Expires=Thu, 01 Jan 1970|Max-Age=0)/,
    );
    expect(
      (await request(app).post('/api/v1/auth/refresh').set(CSRF).set('Cookie', cookie)).status,
    ).toBe(401);
    expect((await request(app).post('/api/v1/auth/logout').set(CSRF)).status).toBe(204);
  });
});

describe('/users/me', () => {
  it('needs a valid bearer token', async () => {
    expect((await request(app).get('/api/v1/users/me')).status).toBe(401);
    expect(
      (await request(app).get('/api/v1/users/me').set('Authorization', 'Bearer nonsense')).status,
    ).toBe(401);
    expect(
      (await request(app).get('/api/v1/users/me').set('Authorization', 'Basic abc')).status,
    ).toBe(401);
    const { token } = await signUp();
    const me = await as(token).get('/users/me');
    expect(me.status).toBe(200);
    expect(userSchema.parse(me.body).email).toBe('ann@example.com');
  });

  it('refuses an access token after it expires', async () => {
    const { token } = await signUp();
    clock = new Date(clock.getTime() + 16 * 60_000);
    const res = await as(token).get('/users/me');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('INVALID_TOKEN');
  });

  it('updates the profile and refuses unknown fields', async () => {
    const { token } = await signUp();
    const res = await as(token).patch('/users/me', { displayName: 'Ann B', theme: 'dark' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ displayName: 'Ann B', theme: 'dark' });
    expect((await as(token).patch('/users/me', { role: 'admin' })).status).toBe(422);
    expect((await as(token).patch('/users/me', {})).status).toBe(422);
  });

  it('changes the password, handing this device a new session', async () => {
    const { token, cookie } = await signUp();
    const wrong = await as(token).post('/users/me/change-password', {
      currentPassword: 'nope-nope-nope',
      newPassword: 'another passphrase',
    });
    expect(wrong.status).toBe(422);
    expect(wrong.body.errors[0].path).toBe('currentPassword');
    const ok = await as(token).post('/users/me/change-password', {
      currentPassword: PASSWORD,
      newPassword: 'another passphrase',
    });
    expect(ok.status).toBe(200);
    authResponseSchema.parse(ok.body);
    expect(
      (await request(app).post('/api/v1/auth/refresh').set(CSRF).set('Cookie', cookie)).status,
    ).toBe(401);
    expect(
      (await request(app).post('/api/v1/auth/refresh').set(CSRF).set('Cookie', refreshCookie(ok)))
        .status,
    ).toBe(200);
  });

  it('exports all of the data as a download, without the password hash', async () => {
    const { token } = await signUp();
    await as(token).post('/projects', { name: 'Mine' });
    const res = await as(token).get('/users/me/export');
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toMatch(/attachment/);
    expect(res.body.projects).toHaveLength(1);
    expect(JSON.stringify(res.body)).not.toMatch(/argon2|passwordHash/);
  });

  it('deletes the account with the password; the token then stops working', async () => {
    const { token } = await signUp();
    expect((await as(token).delete('/users/me', {})).status).toBe(422);
    expect((await as(token).delete('/users/me', { password: 'not-it-at-all' })).status).toBe(422);
    const res = await as(token).delete('/users/me', { password: PASSWORD });
    expect(res.status).toBe(204);
    expect((await as(token).get('/users/me')).status).toBe(401);
    expect(
      (
        await request(app)
          .post('/api/v1/auth/login')
          .send({ email: 'ann@example.com', password: PASSWORD })
      ).status,
    ).toBe(401);
  });
});

describe('projects', () => {
  it('creates, lists, opens and renames a project', async () => {
    const { token } = await signUp();
    const created = await as(token).post('/projects', {
      name: 'Divider',
      document: createVoltageDividerDocument().doc,
    });
    expect(created.status).toBe(201);
    expect(created.headers.etag).toBe('"1"');
    const project = projectDetailSchema.parse(created.body);
    expect(project.componentCount).toBeGreaterThan(0);

    const list = await as(token).get('/projects?sort=name');
    expect(projectPageSchema.parse(list.body).total).toBe(1);
    expect(list.body.data[0]).not.toHaveProperty('draft');

    const opened = await as(token).get(`/projects/${project.id}`);
    expect(opened.status).toBe(200);
    expect(opened.headers.etag).toBe('"1"');
    expect(
      (await as(token).patch(`/projects/${project.id}`, { name: 'Renamed', isFavorite: true }))
        .body,
    ).toMatchObject({ name: 'Renamed', isFavorite: true });
    expect((await as(token).get('/projects?favorite=true')).body.total).toBe(1);
    expect((await as(token).get('/projects?favorite=maybe')).status).toBe(422);
  });

  it('autosaves with If-Match, and a stale save is a 409 that carries the current revision', async () => {
    const { token } = await signUp();
    const { id } = (await as(token).post('/projects', { name: 'P' })).body as { id: string };
    const document = createVoltageDividerDocument().doc;

    const saved = await as(token).put(`/projects/${id}/draft`, { document }).set('If-Match', '"1"');
    expect(saved.status).toBe(200);
    expect(saved.body.draftRevision).toBe(2);
    expect(saved.headers.etag).toBe('"2"');

    const stale = await as(token).put(`/projects/${id}/draft`, { document }).set('If-Match', '"1"');
    expect(stale.status).toBe(409);
    expect(stale.headers['content-type']).toMatch(/problem\+json/);
    expect(stale.body).toMatchObject({ code: 'REVISION_CONFLICT', currentRevision: 2 });
    problemDetailsSchema.parse(stale.body);

    expect((await as(token).put(`/projects/${id}/draft`, { document })).status).toBe(428);
    expect(
      (
        await as(token)
          .put(`/projects/${id}/draft`, { document: { nope: 1 } })
          .set('If-Match', '"2"')
      ).status,
    ).toBe(422);
  });

  it("answers another user's project exactly as a missing one: 404, the same body", async () => {
    const ann = await signUp();
    const bob = await signUp('bob@example.com');
    const { id } = (await as(ann.token).post('/projects', { name: 'Private' })).body as {
      id: string;
    };
    const theirs = await as(bob.token).get(`/projects/${id}`);
    const missing = await as(bob.token).get(`/projects/${crypto.randomUUID()}`);
    expect(theirs.status).toBe(404);
    expect({ ...theirs.body, requestId: undefined }).toEqual({
      ...missing.body,
      requestId: undefined,
    });
    for (const attempt of [
      as(bob.token).patch(`/projects/${id}`, { name: 'x' }),
      as(bob.token)
        .put(`/projects/${id}/draft`, { document: createVoltageDividerDocument().doc })
        .set('If-Match', '"1"'),
      as(bob.token).delete(`/projects/${id}`),
      as(bob.token).get(`/projects/${id}/versions`),
      as(bob.token).get(`/projects/${id}/export`),
    ]) {
      expect((await attempt).status).toBe(404);
    }
    expect((await as(bob.token).get('/projects')).body.total).toBe(0);
    expect((await as(ann.token).get(`/projects/${id}`)).body.name).toBe('Private');
  });

  it('refuses an id that is not a UUID with 422, before touching the database', async () => {
    const { token } = await signUp();
    expect((await as(token).get('/projects/123')).status).toBe(422);
  });

  it('keeps versions and restores one, saving the replaced draft first', async () => {
    const { token } = await signUp();
    const { id } = (await as(token).post('/projects', { name: 'P' })).body as { id: string };
    const v1 = await as(token).post(`/projects/${id}/versions`, { label: 'Before change' });
    expect(v1.status).toBe(201);
    await as(token)
      .put(`/projects/${id}/draft`, { document: createVoltageDividerDocument().doc })
      .set('If-Match', '"1"');
    const restored = await as(token).post(`/projects/${id}/versions/${v1.body.id}/restore`);
    expect(restored.status).toBe(200);
    expect(restored.body.componentCount).toBe(0);
    expect(restored.headers.etag).toBe('"3"');
    const versions = await as(token).get(`/projects/${id}/versions`);
    expect(versions.body.map((v: { kind: string }) => v.kind)).toEqual([
      'restore',
      'auto',
      'manual',
    ]);
    const one = await as(token).get(`/projects/${id}/versions/${v1.body.id}`);
    expect(one.body.document.meta.name).toBe('P');
  });

  it('exports a file and imports it back as a new project', async () => {
    const { token } = await signUp();
    const { id } = (
      await as(token).post('/projects', {
        name: 'Divider',
        document: createVoltageDividerDocument().doc,
      })
    ).body as { id: string };
    const file = await as(token).get(`/projects/${id}/export`);
    expect(file.headers['content-disposition']).toBe('attachment; filename="Divider.eee.json"');
    const imported = await as(token).post('/projects/import', { file: file.body });
    expect(imported.status).toBe(201);
    expect(imported.body.name).toBe('Divider');
    expect(imported.body.id).not.toBe(id);
    const bad = await as(token).post('/projects/import', { file: { hello: 'world' } });
    expect(bad.status).toBe(422);
    expect(bad.body.errors[0].path).toBe('file');
  });

  it('trashes, restores, duplicates and deletes for good', async () => {
    const { token } = await signUp();
    const { id } = (await as(token).post('/projects', { name: 'P' })).body as { id: string };
    expect((await as(token).delete(`/projects/${id}`)).status).toBe(204);
    expect((await as(token).get(`/projects/${id}`)).status).toBe(404);
    expect((await as(token).get('/projects?trashed=true')).body.total).toBe(1);
    expect((await as(token).post(`/projects/${id}/restore`)).status).toBe(200);
    const copy = await as(token).post(`/projects/${id}/duplicate`, {});
    expect(copy.status).toBe(201);
    expect(copy.body.name).toBe('P (copy)');
    expect((await as(token).delete(`/projects/${id}?permanent=true`)).status).toBe(204);
    expect((await as(token).post(`/projects/${id}/restore`)).status).toBe(404);
  });
});

describe('folders', () => {
  it('creates a tree, refuses a cycle, and deleting moves projects to the top level', async () => {
    const { token } = await signUp();
    const a = (await as(token).post('/folders', { name: 'A' })).body as { id: string };
    const b = (await as(token).post('/folders', { name: 'B', parentId: a.id })).body as {
      id: string;
    };
    const cycle = await as(token).patch(`/folders/${a.id}`, { parentId: b.id });
    expect(cycle.status).toBe(409);
    expect(cycle.body.code).toBe('FOLDER_CYCLE');
    const p = (await as(token).post('/projects', { name: 'In B', folderId: b.id })).body as {
      id: string;
    };
    expect((await as(token).get(`/projects?folderId=${b.id}`)).body.total).toBe(1);
    expect((await as(token).delete(`/folders/${a.id}`)).status).toBe(204);
    expect((await as(token).get('/folders')).body).toEqual([]);
    expect((await as(token).get(`/projects/${p.id}`)).body.folderId).toBeNull();
  });
});

describe('learning and practice', () => {
  it('stores lesson progress', async () => {
    const { token } = await signUp();
    const put = await as(token).put('/learning/progress/thevenin', { status: 'completed' });
    expect(put.status).toBe(200);
    expect(put.body).toMatchObject({
      lessonSlug: 'thevenin',
      status: 'completed',
      lastStepIndex: 0,
    });
    expect((await as(token).get('/learning/progress')).body).toHaveLength(1);
    expect(
      (await as(token).put('/learning/progress/Not_A_Slug', { status: 'completed' })).status,
    ).toBe(422);
  });

  it('marks a practice answer on the server and keeps the score of first attempts', async () => {
    const { token } = await signUp();
    const problem = generateProblem({ template: 'series-parallel', unknown: 'itotal', seed: 11 })!;
    const solved = solveProblem({
      template: problem.template,
      unknown: problem.unknown,
      values: problem.values,
    });
    if (solved.status !== 'ok') throw new Error('unsolvable');
    const ref = { template: problem.template, unknown: problem.unknown, seed: problem.seed };
    const right = await as(token).post('/practice/attempts', {
      ...ref,
      answer: String(solved.answer.value),
    });
    expect(right.status).toBe(200);
    expect(right.body).toMatchObject({ status: 'correct', counted: true });
    const scores = await as(token).get('/practice/scores');
    expect(scores.body).toEqual([{ topic: 'series-parallel/itotal', attempts: 1, correct: 1 }]);
    expect(
      (await as(token).post('/practice/attempts', { ...ref, seed: -1, answer: '1' })).status,
    ).toBe(422);
  });
});

describe('analysis stays public', () => {
  it('solves without signing in', async () => {
    const res = await request(app)
      .post('/api/v1/analysis/dc')
      .send({ document: createVoltageDividerDocument().doc });
    expect(res.status).toBe(200);
  });
});

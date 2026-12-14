import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { harness } from './harness';

const CSRF = { 'X-Requested-With': 'eee-studio' };

describe('signed-in devices', () => {
  it('lists each device once, and marks the one making the request', async () => {
    const h = harness();
    const first = await h.signUp();
    const second = await h.signIn();
    const list = await h.as(first.token, first.cookie).get('/auth/sessions');
    expect(list.status).toBe(200);
    expect(list.headers['cache-control']).toBe('no-store');
    expect(list.body).toHaveLength(2);
    expect(list.body.filter((s: { current: boolean }) => s.current)).toHaveLength(1);
    expect(Object.keys(list.body[0]).sort()).toEqual([
      'current',
      'expiresAt',
      'id',
      'lastActiveAt',
      'userAgent',
    ]);

    const asSecond = await h.as(second.token, second.cookie).get('/auth/sessions');
    const current = asSecond.body.find((s: { current: boolean }) => s.current);
    const other = list.body.find((s: { current: boolean }) => s.current);
    expect(current.id).not.toBe(other.id);
  });

  it('shows no device as current when the request carries no refresh cookie', async () => {
    const h = harness();
    const ann = await h.signUp();
    const list = await h.as(ann.token).get('/auth/sessions');
    expect(list.body.every((s: { current: boolean }) => !s.current)).toBe(true);
  });

  it('signs one device out, which can then no longer refresh', async () => {
    const h = harness();
    const first = await h.signUp();
    const second = await h.signIn();
    const list = await h.as(first.token, first.cookie).get('/auth/sessions');
    const target = list.body.find((s: { current: boolean }) => !s.current);
    const gone = await h.as(first.token).delete(`/auth/sessions/${target.id}`);
    expect(gone.status).toBe(204);
    const refresh = await request(h.app)
      .post('/api/v1/auth/refresh')
      .set(CSRF)
      .set('Cookie', second.cookie);
    expect(refresh.status).toBe(401);
    expect((await h.as(first.token, first.cookie).get('/auth/sessions')).body).toHaveLength(1);
    expect((await h.as(first.token).delete(`/auth/sessions/${target.id}`)).status).toBe(404);
  });

  it('never lets one user end another user’s session', async () => {
    const h = harness();
    const ann = await h.signUp();
    const bob = await h.signUp('bob@example.com', 'Bob');
    const bobs = (await h.as(bob.token, bob.cookie).get('/auth/sessions')).body[0];
    expect((await h.as(ann.token).delete(`/auth/sessions/${bobs.id}`)).status).toBe(404);
    expect((await h.as(bob.token, bob.cookie).get('/auth/sessions')).body).toHaveLength(1);
  });

  it('signs out every other device and keeps this one', async () => {
    const h = harness();
    const first = await h.signUp();
    await h.signIn();
    await h.signIn();
    const res = await h.as(first.token, first.cookie).delete('/auth/sessions');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ended: 2 });
    const list = await h.as(first.token, first.cookie).get('/auth/sessions');
    expect(list.body).toHaveLength(1);
    expect(list.body[0].current).toBe(true);
    const keep = await request(h.app)
      .post('/api/v1/auth/refresh')
      .set(CSRF)
      .set('Cookie', first.cookie);
    expect(keep.status).toBe(200);
  });

  it('needs a signed-in user', async () => {
    const h = harness();
    expect((await request(h.app).get('/api/v1/auth/sessions')).status).toBe(401);
    expect((await request(h.app).delete('/api/v1/auth/sessions')).status).toBe(401);
  });
});

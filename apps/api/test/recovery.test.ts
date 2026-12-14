import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { AppConfig } from '../src/app';
import { PASSWORD, harness } from './harness';

const NEW_PASSWORD = 'a brand new passphrase';
const CSRF = { 'X-Requested-With': 'eee-studio' };

describe('confirming an e-mail address', () => {
  it('mails a link when an account is created, and the link confirms the address once', async () => {
    const h = harness();
    const ann = await h.signUp();
    expect(ann.user.emailVerified).toBe(false);
    await h.mailCount(1);
    expect(h.outbox.sent[0]).toMatchObject({ to: 'ann@example.com' });
    expect(h.outbox.sent[0]!.text).toContain('https://studio.example.com/verify-email?token=');
    expect(h.outbox.sent[0]!.subject).toMatch(/Confirm/);

    const token = h.tokenFrom(0);
    const done = await request(h.app).post('/api/v1/auth/verify-email').send({ token });
    expect(done.status).toBe(204);
    const me = await h.as(ann.token).get('/users/me');
    expect(me.body.emailVerified).toBe(true);

    const again = await request(h.app).post('/api/v1/auth/verify-email').send({ token });
    expect(again.status).toBe(400);
    expect(again.body.code).toBe('INVALID_TOKEN');
  });

  it('refuses a token that is wrong or has expired, with the same message', async () => {
    const h = harness();
    await h.signUp();
    await h.mailCount(1);
    const wrong = await request(h.app)
      .post('/api/v1/auth/verify-email')
      .send({ token: 'x'.repeat(43) });
    expect(wrong.status).toBe(400);
    h.clock.now = new Date(h.clock.now.getTime() + 25 * 3_600_000);
    const late = await request(h.app)
      .post('/api/v1/auth/verify-email')
      .send({ token: h.tokenFrom(0) });
    expect(late.status).toBe(400);
    expect(late.body.detail).toBe(wrong.body.detail);
  });

  it('sends a new link on request, which replaces the old one, and does nothing once confirmed', async () => {
    const h = harness();
    const ann = await h.signUp();
    await h.mailCount(1);
    const resend = await h.as(ann.token).post('/auth/send-verification');
    expect(resend.status).toBe(202);
    await h.mailCount(2);
    const old = await request(h.app)
      .post('/api/v1/auth/verify-email')
      .send({ token: h.tokenFrom(0) });
    expect(old.status).toBe(400);
    const fresh = await request(h.app)
      .post('/api/v1/auth/verify-email')
      .send({ token: h.tokenFrom(1) });
    expect(fresh.status).toBe(204);
    const after = await h.as(ann.token).post('/auth/send-verification');
    expect(after.status).toBe(204);
    expect(h.outbox.sent).toHaveLength(2);
  });

  it('limits the confirmation mails an account can ask for in an hour', async () => {
    const h = harness();
    const ann = await h.signUp(); // the first mail
    expect((await h.as(ann.token).post('/auth/send-verification')).status).toBe(202);
    expect((await h.as(ann.token).post('/auth/send-verification')).status).toBe(202);
    expect((await h.as(ann.token).post('/auth/send-verification')).status).toBe(429);
    // An hour later the limit has reset. The access token lasts 15 minutes, so sign in again first.
    h.clock.now = new Date(h.clock.now.getTime() + 3_700_000);
    const later = await h.signIn();
    expect((await h.as(later.token).post('/auth/send-verification')).status).toBe(202);
  });

  it('needs a signed-in user to ask for a new link', async () => {
    const h = harness();
    expect((await request(h.app).post('/api/v1/auth/send-verification')).status).toBe(401);
  });

  it('still creates the account when the mail cannot be sent', async () => {
    const h = harness();
    h.outbox.send = async () => {
      throw new Error('smtp down');
    };
    const res = await request(h.app)
      .post('/api/v1/auth/register')
      .send({ email: 'bob@example.com', password: PASSWORD, displayName: 'Bob' });
    expect(res.status).toBe(201);
  });
});

describe('forgotten passwords', () => {
  it('answers the same for an address with an account and one without, and mails only the first', async () => {
    const h = harness();
    await h.signUp();
    await h.mailCount(1); // the confirmation
    const known = await request(h.app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'ann@example.com' });
    const unknown = await request(h.app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'nobody@example.com' });
    expect(known.status).toBe(202);
    expect(unknown.status).toBe(202);
    expect(known.body).toEqual(unknown.body);
    await h.mailCount(2);
    expect(h.outbox.sent[1]).toMatchObject({ to: 'ann@example.com' });
    expect(h.outbox.sent[1]!.text).toContain('https://studio.example.com/reset-password?token=');
    expect(h.outbox.sent.some((m) => m.to === 'nobody@example.com')).toBe(false);
  });

  it('sets a new password with the link: the old one stops working, every device signs out, and the link is spent', async () => {
    const h = harness();
    const ann = await h.signUp();
    await request(h.app).post('/api/v1/auth/forgot-password').send({ email: 'ann@example.com' });
    await h.mailCount(2);
    const token = h.tokenFrom(1);

    const done = await request(h.app)
      .post('/api/v1/auth/reset-password')
      .send({ token, password: NEW_PASSWORD });
    expect(done.status).toBe(204);

    expect((await h.signIn('ann@example.com', PASSWORD)).res.status).toBe(401);
    expect((await h.signIn('ann@example.com', NEW_PASSWORD)).res.status).toBe(200);
    const refreshed = await request(h.app)
      .post('/api/v1/auth/refresh')
      .set(CSRF)
      .set('Cookie', ann.cookie);
    expect(refreshed.status).toBe(401);

    const reuse = await request(h.app)
      .post('/api/v1/auth/reset-password')
      .send({ token, password: 'another passphrase' });
    expect(reuse.status).toBe(400);
    expect(reuse.body.code).toBe('INVALID_TOKEN');
    // The owner is told that the password changed.
    await h.mailCount(3);
    expect(h.outbox.sent[2]!.subject).toMatch(/changed/);
  });

  it('counts the reset as proof of the address', async () => {
    const h = harness();
    const ann = await h.signUp();
    await request(h.app).post('/api/v1/auth/forgot-password').send({ email: 'ann@example.com' });
    await h.mailCount(2);
    await request(h.app)
      .post('/api/v1/auth/reset-password')
      .send({ token: h.tokenFrom(1), password: NEW_PASSWORD });
    const login = await h.signIn('ann@example.com', NEW_PASSWORD);
    const me = await h.as(login.token).get('/users/me');
    expect(me.body.emailVerified).toBe(true);
    expect(ann.user.emailVerified).toBe(false);
  });

  it('refuses a link that has expired, and a weak password without using the link up', async () => {
    const h = harness();
    await h.signUp();
    await request(h.app).post('/api/v1/auth/forgot-password').send({ email: 'ann@example.com' });
    await h.mailCount(2);
    const token = h.tokenFrom(1);

    const weak = await request(h.app)
      .post('/api/v1/auth/reset-password')
      .send({ token, password: 'short' });
    expect(weak.status).toBe(422);
    const ok = await request(h.app)
      .post('/api/v1/auth/reset-password')
      .send({ token, password: NEW_PASSWORD });
    expect(ok.status).toBe(204);

    await request(h.app).post('/api/v1/auth/forgot-password').send({ email: 'ann@example.com' });
    await h.mailCount(4); // the reset mail and the "password changed" notice came before
    h.clock.now = new Date(h.clock.now.getTime() + 61 * 60_000);
    const late = await request(h.app)
      .post('/api/v1/auth/reset-password')
      .send({ token: h.tokenFrom(h.outbox.sent.length - 1), password: 'yet another passphrase' });
    expect(late.status).toBe(400);
  });

  it('keeps only the latest link valid', async () => {
    const h = harness();
    await h.signUp();
    await request(h.app).post('/api/v1/auth/forgot-password').send({ email: 'ann@example.com' });
    await h.mailCount(2);
    await request(h.app).post('/api/v1/auth/forgot-password').send({ email: 'ann@example.com' });
    await h.mailCount(3);
    const first = await request(h.app)
      .post('/api/v1/auth/reset-password')
      .send({ token: h.tokenFrom(1), password: NEW_PASSWORD });
    expect(first.status).toBe(400);
    const second = await request(h.app)
      .post('/api/v1/auth/reset-password')
      .send({ token: h.tokenFrom(2), password: NEW_PASSWORD });
    expect(second.status).toBe(204);
  });

  it('quietly stops mailing one address after three requests in an hour', async () => {
    const h = harness();
    await h.signUp();
    await h.mailCount(1);
    for (let i = 0; i < 5; i += 1) {
      const res = await request(h.app)
        .post('/api/v1/auth/forgot-password')
        .send({ email: 'ann@example.com' });
      expect(res.status).toBe(202);
    }
    await h.mailCount(4); // the confirmation and three resets
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(h.outbox.sent).toHaveLength(4);
  });

  it('does nothing for an account that has been deleted', async () => {
    const h = harness();
    const ann = await h.signUp();
    await h.as(ann.token).delete('/users/me', { password: PASSWORD });
    await request(h.app).post('/api/v1/auth/forgot-password').send({ email: 'ann@example.com' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(h.outbox.sent.filter((m) => /Reset/.test(m.subject))).toHaveLength(0);
  });

  it('limits requests per address, whatever the e-mail', async () => {
    const h = harness({ config: { AUTH_RESET_RATE_MAX: 2 } as Partial<AppConfig> });
    for (let i = 0; i < 2; i += 1) {
      expect(
        (
          await request(h.app)
            .post('/api/v1/auth/forgot-password')
            .send({ email: `u${i}@example.com` })
        ).status,
      ).toBe(202);
    }
    expect(
      (await request(h.app).post('/api/v1/auth/forgot-password').send({ email: 'u3@example.com' }))
        .status,
    ).toBe(429);
  });

  it('answers a malformed request with a 422, not a mail', async () => {
    const h = harness();
    expect(
      (await request(h.app).post('/api/v1/auth/forgot-password').send({ email: 'not-an-email' }))
        .status,
    ).toBe(422);
    expect(
      (
        await request(h.app)
          .post('/api/v1/auth/reset-password')
          .send({ token: 'short', password: NEW_PASSWORD })
      ).status,
    ).toBe(422);
  });
});

describe('refusing breached passwords', () => {
  const pwned = { breachCount: async (p: string) => (p === 'letmein-letmein' ? 9000 : 0) };

  it('refuses one when registering, changing and resetting, naming the field', async () => {
    const h = harness({ passwordCheck: pwned });
    const reg = await request(h.app)
      .post('/api/v1/auth/register')
      .send({ email: 'bob@example.com', password: 'letmein-letmein', displayName: 'Bob' });
    expect(reg.status).toBe(422);
    expect(reg.body.errors[0].path).toBe('password');
    expect(reg.body.errors[0].message).toMatch(/data breach/);

    const ann = await h.signUp();
    const change = await h.as(ann.token).post('/users/me/change-password', {
      currentPassword: PASSWORD,
      newPassword: 'letmein-letmein',
    });
    expect(change.status).toBe(422);
    expect(change.body.errors[0].path).toBe('newPassword');

    await request(h.app).post('/api/v1/auth/forgot-password').send({ email: 'ann@example.com' });
    await h.mailCount(2);
    const token = h.tokenFrom(1);
    const reset = await request(h.app)
      .post('/api/v1/auth/reset-password')
      .send({ token, password: 'letmein-letmein' });
    expect(reset.status).toBe(422);
    // The link is still good for a better password.
    const retry = await request(h.app)
      .post('/api/v1/auth/reset-password')
      .send({ token, password: NEW_PASSWORD });
    expect(retry.status).toBe(204);
  });
});

import { describe, expect, it } from 'vitest';
import { loadEnv } from '../src/config/env';

describe('loadEnv', () => {
  it('applies defaults and parses lists', () => {
    const env = loadEnv({
      DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
      CORS_ORIGINS: 'http://a.test, http://b.test',
      JWT_SECRET: 'a'.repeat(32),
    });
    expect(env.PORT).toBe(4000);
    expect(env.CORS_ORIGINS).toEqual(['http://a.test', 'http://b.test']);
    expect(env.RATE_LIMIT_MAX).toBe(300);
    expect(env.TRUST_PROXY).toBe(0);
    expect(env.ACCESS_TOKEN_TTL_SECONDS).toBe(900);
    expect(env.REFRESH_TOKEN_TTL_DAYS).toBe(7);
    expect(env.COOKIE_SECURE).toBe(true);
  });

  it('has defaults for mail, the breach check, saved runs and the purge', () => {
    const env = loadEnv({ DATABASE_URL: 'x', JWT_SECRET: 'a'.repeat(32) });
    expect(env.APP_URL).toBe('http://localhost:5173');
    expect(env.SMTP_URL).toBeUndefined();
    expect(env.BREACH_CHECK).toBe(false);
    expect(env.PURGE_GRACE_DAYS).toBe(30);
    expect(env.MAX_RUNS_PER_PROJECT).toBe(50);
    expect(env.MAX_NOTES_PER_USER).toBe(1000);
  });

  it('reads BREACH_CHECK and MAIL_LOG_BODY as words, and refuses a bad APP_URL or purge period', () => {
    const base = { DATABASE_URL: 'x', JWT_SECRET: 'a'.repeat(32) };
    expect(loadEnv({ ...base, BREACH_CHECK: 'on' }).BREACH_CHECK).toBe(true);
    expect(loadEnv({ ...base, MAIL_LOG_BODY: 'true' }).MAIL_LOG_BODY).toBe(true);
    expect(() => loadEnv({ ...base, BREACH_CHECK: 'maybe' })).toThrow(/BREACH_CHECK/);
    expect(() => loadEnv({ ...base, APP_URL: 'not a url' })).toThrow(/APP_URL/);
    expect(() => loadEnv({ ...base, PURGE_GRACE_DAYS: '0' })).toThrow(/PURGE_GRACE_DAYS/);
  });

  it('refuses to start without a long enough JWT_SECRET', () => {
    expect(() => loadEnv({ DATABASE_URL: 'x' })).toThrow(/JWT_SECRET/);
    expect(() => loadEnv({ DATABASE_URL: 'x', JWT_SECRET: 'short' })).toThrow(/at least 32/);
  });

  it('reads COOKIE_SECURE as a word, so "false" means false', () => {
    const env = loadEnv({ DATABASE_URL: 'x', JWT_SECRET: 'a'.repeat(32), COOKIE_SECURE: 'false' });
    expect(env.COOKIE_SECURE).toBe(false);
    expect(() =>
      loadEnv({ DATABASE_URL: 'x', JWT_SECRET: 'a'.repeat(32), COOKIE_SECURE: 'yes' }),
    ).toThrow(/COOKIE_SECURE/);
  });

  it('refuses to start without DATABASE_URL', () => {
    expect(() => loadEnv({})).toThrow(/DATABASE_URL/);
  });

  it('reports every invalid setting at once', () => {
    expect(() => loadEnv({ DATABASE_URL: 'x', PORT: '99999', LOG_LEVEL: 'loud' })).toThrow(
      /PORT[\s\S]*LOG_LEVEL/,
    );
  });
});

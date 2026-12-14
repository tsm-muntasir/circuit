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

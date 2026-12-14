import { SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import {
  ARGON2_PARAMETERS,
  dummyHash,
  hashPassword,
  needsRehash,
  verifyPassword,
} from '../src/security/password';
import {
  TOKEN_AUDIENCE,
  TOKEN_ISSUER,
  createAccessTokenSigner,
  newOpaqueToken,
  sha256,
} from '../src/security/tokens';

describe('password hashing', () => {
  it('stores an Argon2id PHC string with the OWASP parameters and a random salt', async () => {
    const a = await hashPassword('correct horse battery');
    const b = await hashPassword('correct horse battery');
    expect(a).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/);
    expect(a).not.toBe(b);
    expect(a).not.toContain('correct');
  });

  it('verifies the right password and refuses a wrong one, including a one-character change', async () => {
    const stored = await hashPassword('correct horse battery');
    expect(await verifyPassword('correct horse battery', stored)).toBe(true);
    expect(await verifyPassword('correct horse batterY', stored)).toBe(false);
    expect(await verifyPassword('', stored)).toBe(false);
  });

  it('handles any Unicode password', async () => {
    const stored = await hashPassword('Ωμέγα 電圧 🔌 passphrase');
    expect(await verifyPassword('Ωμέγα 電圧 🔌 passphrase', stored)).toBe(true);
  });

  it('never matches a malformed or tampered hash, and refuses parameters that would be too costly', async () => {
    const stored = await hashPassword('pw-pw-pw-pw');
    expect(await verifyPassword('pw-pw-pw-pw', 'plain text')).toBe(false);
    expect(await verifyPassword('pw-pw-pw-pw', stored.replace('argon2id', 'argon2i'))).toBe(false);
    expect(await verifyPassword('pw-pw-pw-pw', stored.replace('m=19456', 'm=9999999'))).toBe(false);
    expect(await verifyPassword('pw-pw-pw-pw', stored.slice(0, -2))).toBe(false);
  });

  it('asks for a rehash only when the stored parameters are weaker than the current ones', async () => {
    const current = await hashPassword('pw-pw-pw-pw');
    expect(needsRehash(current)).toBe(false);
    const weak = await hashPassword('pw-pw-pw-pw', {
      ...ARGON2_PARAMETERS,
      memory: 4096,
      passes: 1,
    });
    expect(needsRehash(weak)).toBe(true);
    expect(await verifyPassword('pw-pw-pw-pw', weak)).toBe(true);
    expect(needsRehash('garbage')).toBe(true);
  });

  it('has a dummy hash for unknown accounts that matches no ordinary password', async () => {
    const dummy = await dummyHash();
    expect(dummy).toBe(await dummyHash());
    expect(await verifyPassword('password123', dummy)).toBe(false);
  });
});

describe('access tokens', () => {
  const secret = 's'.repeat(40);

  it('signs and verifies, returning the user id', async () => {
    const signer = createAccessTokenSigner(secret, 900);
    const token = await signer.sign('user-1');
    expect(token.split('.')).toHaveLength(3);
    expect(await signer.verify(token)).toBe('user-1');
  });

  it('refuses an expired token, and accepts it just before expiry', async () => {
    let clock = new Date('2026-01-01T00:00:00Z');
    const signer = createAccessTokenSigner(secret, 900, () => clock);
    const token = await signer.sign('user-1');
    clock = new Date('2026-01-01T00:14:59Z');
    expect(await signer.verify(token)).toBe('user-1');
    clock = new Date('2026-01-01T00:15:01Z');
    expect(await signer.verify(token)).toBeUndefined();
  });

  it('refuses a token signed with another key, a tampered one, and garbage', async () => {
    const signer = createAccessTokenSigner(secret, 900);
    const other = createAccessTokenSigner('t'.repeat(40), 900);
    const token = await signer.sign('user-1');
    expect(await other.verify(token)).toBeUndefined();
    const [header, payload, signature] = token.split('.');
    const forged = Buffer.from(
      JSON.stringify({
        sub: 'admin',
        iss: TOKEN_ISSUER,
        aud: TOKEN_AUDIENCE,
        iat: 1,
        exp: 9_999_999_999,
      }),
    ).toString('base64url');
    expect(await signer.verify(`${header}.${forged}.${signature}`)).toBeUndefined();
    expect(await signer.verify(`${header}.${payload}.`)).toBeUndefined();
    expect(await signer.verify('not.a.token')).toBeUndefined();
    expect(await signer.verify('')).toBeUndefined();
  });

  it('refuses the "none" algorithm and a token for another audience', async () => {
    const signer = createAccessTokenSigner(secret, 900);
    const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: 'user-1', iss: TOKEN_ISSUER, aud: TOKEN_AUDIENCE, iat: 1, exp: 9_999_999_999 })).toString('base64url')}.`;
    expect(await signer.verify(none)).toBeUndefined();
    const key = new TextEncoder().encode(secret);
    const elsewhere = await new SignJWT({})
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('user-1')
      .setIssuer(TOKEN_ISSUER)
      .setAudience('another-app')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(key);
    expect(await signer.verify(elsewhere)).toBeUndefined();
  });

  it('refuses a secret shorter than 32 characters', () => {
    expect(() => createAccessTokenSigner('short', 900)).toThrow(/32/);
  });
});

describe('opaque tokens', () => {
  it('are 256 random bits, URL-safe, and hashed with SHA-256', () => {
    const a = newOpaqueToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newOpaqueToken()).not.toBe(a);
    expect(sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

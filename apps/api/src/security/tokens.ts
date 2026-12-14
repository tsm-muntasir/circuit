import { createHash, randomBytes } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';

/**
 * Access tokens are short-lived JWTs signed with HS256 (docs/02-architecture.md section 8). Refresh tokens are
 * random opaque strings. Only their SHA-256 hash is stored, so a copy of the database cannot be used to sign in.
 */

export const TOKEN_ISSUER = 'eee-circuit-studio';
export const TOKEN_AUDIENCE = 'eee-circuit-studio-api';

export interface AccessTokenSigner {
  sign(userId: string): Promise<string>;
  /** The user id, or `undefined` for a token that is malformed, expired, or not signed by this server. */
  verify(token: string): Promise<string | undefined>;
  readonly ttlSeconds: number;
}

export function createAccessTokenSigner(
  secret: string,
  ttlSeconds: number,
  now: () => Date = () => new Date(),
): AccessTokenSigner {
  if (secret.length < 32)
    throw new Error('The access token secret must be at least 32 characters.');
  const key = new TextEncoder().encode(secret);
  return {
    ttlSeconds,
    sign: (userId) => {
      const issuedAt = Math.floor(now().getTime() / 1000);
      return new SignJWT({})
        .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
        .setSubject(userId)
        .setIssuer(TOKEN_ISSUER)
        .setAudience(TOKEN_AUDIENCE)
        .setIssuedAt(issuedAt)
        .setExpirationTime(issuedAt + ttlSeconds)
        .sign(key);
    },
    verify: async (token) => {
      try {
        const { payload } = await jwtVerify(token, key, {
          algorithms: ['HS256'],
          issuer: TOKEN_ISSUER,
          audience: TOKEN_AUDIENCE,
          currentDate: now(),
          requiredClaims: ['sub', 'exp', 'iat'],
        });
        return typeof payload.sub === 'string' && payload.sub !== '' ? payload.sub : undefined;
      } catch {
        return undefined;
      }
    },
  };
}

/** A new opaque token: 32 random bytes, URL-safe. */
export function newOpaqueToken(): string {
  return randomBytes(32).toString('base64url');
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

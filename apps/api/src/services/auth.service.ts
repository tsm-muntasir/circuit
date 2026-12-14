import type { LoginRequest, RegisterRequest } from '@eee/schemas';
import { randomUUID } from 'node:crypto';
import type { UserRecord } from '../domain/records';
import type { Store } from '../repositories/store';
import { noPasswordCheck } from '../security/breach';
import type { PasswordCheck } from '../security/breach';
import { dummyHash, hashPassword, needsRehash, verifyPassword } from '../security/password';
import type { AccessTokenSigner } from '../security/tokens';
import { newOpaqueToken, sha256 } from '../security/tokens';
import { AppError } from '../utils/errors';
import { breachedPassword } from './breached';

/**
 * Sign-in, sessions and refresh-token rotation (docs/02-architecture.md section 8).
 *
 * A session is a short-lived access token plus an opaque refresh token. Every refresh replaces the refresh token
 * with a new one in the same family. Presenting a token that was already replaced means it was copied, so the
 * whole family is revoked and every device in it must sign in again.
 */

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}

export interface Session {
  user: UserRecord;
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  refreshExpiresAt: Date;
}

export interface AuthOptions {
  refreshTokenTtlDays: number;
  now?: () => Date;
  /** How the login delay waits. Tests replace it so they do not sleep. */
  sleep?: (ms: number) => Promise<void>;
  /** Refuses passwords found in known breaches. Off unless given. */
  passwords?: PasswordCheck;
  /** Called after an account is created, for example to send the confirmation mail. Must not throw. */
  afterRegister?: (user: UserRecord) => void;
}

/** Failed logins on one account within this window slow down further attempts. */
export const FAILED_LOGIN_WINDOW_MS = 15 * 60 * 1000;
/** Attempts allowed before the delay starts. */
export const FAILED_LOGINS_BEFORE_DELAY = 5;
export const MAX_LOGIN_DELAY_MS = 30_000;
/**
 * Two tabs that refresh at the same moment present the same token. The second is let through, in the same family,
 * if it arrives within this time of the first and the family is still alive. After it, reuse revokes the family.
 */
export const REFRESH_REUSE_GRACE_MS = 10_000;

const INVALID_CREDENTIALS = (): AppError =>
  AppError.unauthorized('INVALID_CREDENTIALS', 'The e-mail address or password is not right.');
const INVALID_SESSION = (): AppError =>
  AppError.unauthorized('INVALID_SESSION', 'Your session has ended. Sign in again.');

/** The delay before the next attempt, after `failures` failed logins in the window. */
export function loginDelayMs(failures: number): number {
  if (failures < FAILED_LOGINS_BEFORE_DELAY) return 0;
  return Math.min(1000 * 2 ** (failures - FAILED_LOGINS_BEFORE_DELAY), MAX_LOGIN_DELAY_MS);
}

export class AuthService {
  private readonly store: Store;
  private readonly signer: AccessTokenSigner;
  private readonly refreshTtlMs: number;
  private readonly now: () => Date;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly passwords: PasswordCheck;
  private readonly afterRegister: (user: UserRecord) => void;

  constructor(store: Store, signer: AccessTokenSigner, options: AuthOptions) {
    this.store = store;
    this.signer = signer;
    this.refreshTtlMs = options.refreshTokenTtlDays * 24 * 60 * 60 * 1000;
    this.now = options.now ?? (() => new Date());
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.passwords = options.passwords ?? noPasswordCheck;
    this.afterRegister = options.afterRegister ?? (() => undefined);
  }

  /**
   * Create an account and sign it in. A taken address is a 409. Without e-mail verification there is no way to
   * answer the same way for a new and a taken address and still sign the new user in, so registration is rate limited
   * instead (docs/05 section 2).
   */
  async register(input: RegisterRequest, meta: RequestMeta): Promise<Session> {
    if ((await this.passwords.breachCount(input.password)) > 0) throw breachedPassword('password');
    const passwordHash = await hashPassword(input.password);
    const created = await this.store.users.create({
      email: input.email,
      passwordHash,
      displayName: input.displayName,
    });
    if (created === 'duplicate') {
      throw AppError.conflict(
        'EMAIL_TAKEN',
        'An account with this e-mail address already exists. Sign in instead.',
      );
    }
    await this.store.audit.record({ userId: created.id, action: 'auth.register', ip: meta.ip });
    this.afterRegister(created);
    return this.startSession(created, meta, randomUUID());
  }

  async login(input: LoginRequest, meta: RequestMeta): Promise<Session> {
    const user = await this.store.users.findByEmail(input.email);
    const active = user !== null && user.deletedAt === null ? user : null;

    if (active !== null) {
      const since = new Date(this.now().getTime() - FAILED_LOGIN_WINDOW_MS);
      const failures = await this.store.audit.countSince(active.id, 'auth.login_failed', since);
      const delay = loginDelayMs(failures);
      // A delay, not a lock-out: an attacker cannot lock a user out by failing on purpose (docs/05 section 2).
      if (delay > 0) await this.sleep(delay);
    }

    // An unknown address is checked against a dummy hash, so it takes as long to refuse as a wrong password.
    const ok = await verifyPassword(input.password, active?.passwordHash ?? (await dummyHash()));
    if (active === null || !ok) {
      if (active !== null)
        await this.store.audit.record({
          userId: active.id,
          action: 'auth.login_failed',
          ip: meta.ip,
        });
      throw INVALID_CREDENTIALS();
    }

    const patch: { lastLoginAt: Date; passwordHash?: string } = { lastLoginAt: this.now() };
    if (needsRehash(active.passwordHash)) patch.passwordHash = await hashPassword(input.password);
    const updated = (await this.store.users.update(active.id, patch)) ?? active;
    await this.store.audit.record({ userId: active.id, action: 'auth.login', ip: meta.ip });
    return this.startSession(updated, meta, randomUUID());
  }

  async refresh(rawToken: string | undefined, meta: RequestMeta): Promise<Session> {
    if (rawToken === undefined || rawToken === '') throw INVALID_SESSION();
    const record = await this.store.refreshTokens.findByHash(sha256(rawToken));
    if (record === null) throw INVALID_SESSION();
    const at = this.now();
    if (record.expiresAt <= at) throw INVALID_SESSION();

    // When the token was live as read, losing the race to revoke it means another request is rotating it at this
    // very moment, so its replacement may not exist yet. That request is ours too, and this one continues the family.
    const live = record.revokedAt === null;
    const won = live && (await this.store.refreshTokens.revoke(record.id, at));
    if (!live && !won) {
      // Already replaced. Either another tab refreshed a moment ago, or a stolen copy is being used.
      const recent = at.getTime() - record.revokedAt!.getTime() <= REFRESH_REUSE_GRACE_MS;
      const allowed =
        recent && (await this.store.refreshTokens.familyHasLiveToken(record.familyId, at));
      if (!allowed) {
        await this.store.refreshTokens.revokeFamily(record.familyId, at);
        await this.store.audit.record({
          userId: record.userId,
          action: 'auth.refresh_reuse',
          ip: meta.ip,
        });
        throw INVALID_SESSION();
      }
    }

    const user = await this.store.users.findById(record.userId);
    if (user === null || user.deletedAt !== null) {
      await this.store.refreshTokens.revokeFamily(record.familyId, at);
      throw INVALID_SESSION();
    }
    return this.startSession(user, meta, record.familyId);
  }

  /** End the session on this device: its whole token family. Always succeeds, even without a session. */
  async logout(rawToken: string | undefined, meta: RequestMeta): Promise<void> {
    if (rawToken === undefined || rawToken === '') return;
    const record = await this.store.refreshTokens.findByHash(sha256(rawToken));
    if (record === null) return;
    await this.store.refreshTokens.revokeFamily(record.familyId, this.now());
    await this.store.audit.record({ userId: record.userId, action: 'auth.logout', ip: meta.ip });
  }

  /** The signed-in user for an access token. A deleted account is refused even while its token has time left. */
  async authenticate(accessToken: string | undefined): Promise<UserRecord> {
    if (accessToken === undefined || accessToken === '') throw AppError.unauthorized();
    const userId = await this.signer.verify(accessToken);
    if (userId === undefined)
      throw AppError.unauthorized(
        'INVALID_TOKEN',
        'Your sign-in has expired. Refresh it or sign in again.',
      );
    const user = await this.store.users.findById(userId);
    if (user === null || user.deletedAt !== null)
      throw AppError.unauthorized('INVALID_TOKEN', 'This account no longer exists.');
    return user;
  }

  /** A new session for a user, optionally continuing a token family. */
  async startSession(user: UserRecord, meta: RequestMeta, familyId: string): Promise<Session> {
    const refreshToken = newOpaqueToken();
    const refreshExpiresAt = new Date(this.now().getTime() + this.refreshTtlMs);
    await this.store.refreshTokens.create({
      userId: user.id,
      familyId,
      tokenHash: sha256(refreshToken),
      expiresAt: refreshExpiresAt,
      userAgent: meta.userAgent === null ? null : meta.userAgent.slice(0, 300),
    });
    return {
      user,
      accessToken: await this.signer.sign(user.id),
      expiresIn: this.signer.ttlSeconds,
      refreshToken,
      refreshExpiresAt,
    };
  }

  /** Check a password for an action that needs it again (changing the password, deleting the account). */
  async confirmPassword(user: UserRecord, password: string): Promise<boolean> {
    return verifyPassword(password, user.passwordHash);
  }

  /**
   * The devices signed in to this account. A device is one family of refresh tokens, and only the live token of each
   * family is listed. `currentRawToken` is the refresh cookie of this request, if it sent one.
   */
  async listSessions(
    user: UserRecord,
    currentRawToken: string | undefined,
  ): Promise<SessionView[]> {
    const live = await this.store.refreshTokens.listLive(user.id, this.now());
    const currentFamily = await this.familyOf(currentRawToken);
    const byFamily = new Map<string, SessionView>();
    for (const token of live) {
      const existing = byFamily.get(token.familyId);
      // Two tokens can be live at once for a moment while two tabs refresh: show the device once.
      if (existing !== undefined && existing.lastActiveAt >= token.createdAt) continue;
      byFamily.set(token.familyId, {
        id: token.familyId,
        lastActiveAt: token.createdAt,
        expiresAt: token.expiresAt,
        userAgent: token.userAgent,
        current: token.familyId === currentFamily,
      });
    }
    return [...byFamily.values()].sort(
      (a, b) => b.lastActiveAt.getTime() - a.lastActiveAt.getTime(),
    );
  }

  /** Sign one device out. 404 when the id is not one of this user's sessions. */
  async endSession(user: UserRecord, familyId: string, meta: RequestMeta): Promise<void> {
    const live = await this.store.refreshTokens.listLive(user.id, this.now());
    if (!live.some((t) => t.familyId === familyId))
      throw AppError.notFound('There is no such session.');
    await this.store.refreshTokens.revokeFamily(familyId, this.now());
    await this.store.audit.record({ userId: user.id, action: 'auth.session_ended', ip: meta.ip });
  }

  /** Sign out every device except the one making the request. Returns how many were ended. */
  async endOtherSessions(
    user: UserRecord,
    currentRawToken: string | undefined,
    meta: RequestMeta,
  ): Promise<number> {
    const keep = await this.familyOf(currentRawToken);
    const at = this.now();
    const families = new Set(
      (await this.store.refreshTokens.listLive(user.id, at)).map((t) => t.familyId),
    );
    let ended = 0;
    for (const familyId of families) {
      if (familyId === keep) continue;
      await this.store.refreshTokens.revokeFamily(familyId, at);
      ended += 1;
    }
    if (ended > 0)
      await this.store.audit.record({
        userId: user.id,
        action: 'auth.sessions_ended',
        ip: meta.ip,
      });
    return ended;
  }

  private async familyOf(rawToken: string | undefined): Promise<string | undefined> {
    if (rawToken === undefined || rawToken === '') return undefined;
    return (await this.store.refreshTokens.findByHash(sha256(rawToken)))?.familyId;
  }
}

export interface SessionView {
  id: string;
  lastActiveAt: Date;
  expiresAt: Date;
  userAgent: string | null;
  current: boolean;
}

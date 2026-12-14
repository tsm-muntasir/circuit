import type { UserRecord } from '../domain/records';
import type { Mailer } from '../mail/mailer';
import type { Store } from '../repositories/store';
import type { PasswordCheck } from '../security/breach';
import { hashPassword } from '../security/password';
import { newOpaqueToken, sha256 } from '../security/tokens';
import { AppError } from '../utils/errors';
import type { Logger } from '../utils/logger';
import type { RequestMeta } from './auth.service';
import { breachedPassword } from './breached';

/**
 * Forgotten passwords and address confirmation (docs/05 section 3.1). Both work the same way: a random token is
 * e-mailed as a link, only its hash is stored, and it can be used once before it expires.
 *
 * Asking for a reset never says whether the address has an account: the answer is the same, and the mail is sent in
 * the background so the time taken does not give it away either.
 */

export interface RecoveryOptions {
  /** The address people reach the web app at, for the links in the mail. */
  appUrl: string;
  logger: Logger;
  resetTtlMinutes?: number;
  verifyTtlHours?: number;
  now?: () => Date;
}

const INVALID_TOKEN = (): AppError =>
  AppError.badRequest('INVALID_TOKEN', 'This link is not valid, or it has expired.');

/** Reset mails one account can have sent in an hour. More are quietly ignored. */
const RESET_MAILS_PER_HOUR = 3;
const VERIFY_MAILS_PER_HOUR = 3;

export class RecoveryService {
  private readonly store: Store;
  private readonly mailer: Mailer;
  private readonly passwords: PasswordCheck;
  private readonly appUrl: string;
  private readonly logger: Logger;
  private readonly resetTtlMs: number;
  private readonly verifyTtlMs: number;
  private readonly now: () => Date;
  /** Mail being sent in the background. Tests wait on it with `idle()`. */
  private readonly sending = new Set<Promise<void>>();

  constructor(store: Store, mailer: Mailer, passwords: PasswordCheck, options: RecoveryOptions) {
    this.store = store;
    this.mailer = mailer;
    this.passwords = passwords;
    this.appUrl = options.appUrl.replace(/\/+$/, '');
    this.logger = options.logger;
    this.resetTtlMs = (options.resetTtlMinutes ?? 60) * 60_000;
    this.verifyTtlMs = (options.verifyTtlHours ?? 24) * 3_600_000;
    this.now = options.now ?? (() => new Date());
  }

  /** Resolves when every mail started so far has been handed over or has failed. */
  async idle(): Promise<void> {
    await Promise.all([...this.sending]);
  }

  private background(to: string, subject: string, text: string): void {
    const task = this.mailer
      .send({ to, subject, text })
      .catch((error: unknown) => {
        this.logger.error({ err: error, subject }, 'Could not send a mail');
      })
      .finally(() => this.sending.delete(task));
    this.sending.add(task);
  }

  async forgotPassword(email: string, meta: RequestMeta): Promise<void> {
    const user = await this.store.users.findByEmail(email);
    if (user === null || user.deletedAt !== null) return;
    const now = this.now();
    const hourAgo = new Date(now.getTime() - 3_600_000);
    if (
      (await this.store.audit.countSince(user.id, 'auth.reset_requested', hourAgo)) >=
      RESET_MAILS_PER_HOUR
    )
      return;
    const raw = newOpaqueToken();
    await this.store.passwordResets.deleteForUser(user.id);
    await this.store.passwordResets.create({
      userId: user.id,
      tokenHash: sha256(raw),
      expiresAt: new Date(now.getTime() + this.resetTtlMs),
    });
    await this.store.audit.record({ userId: user.id, action: 'auth.reset_requested', ip: meta.ip });
    this.background(
      user.email,
      'Reset your EEE Circuit Studio password',
      [
        `Hello ${user.displayName},`,
        '',
        'Someone asked to reset the password of your EEE Circuit Studio account. To choose a new one, open this link:',
        '',
        `${this.appUrl}/reset-password?token=${raw}`,
        '',
        `The link works once and expires in ${Math.round(this.resetTtlMs / 60_000)} minutes.`,
        'If you did not ask for this, you can ignore this message. Your password has not changed.',
      ].join('\n'),
    );
  }

  async resetPassword(token: string, password: string, meta: RequestMeta): Promise<void> {
    const now = this.now();
    const record = await this.store.passwordResets.findByHash(sha256(token));
    if (record === null || record.usedAt !== null || record.expiresAt <= now) throw INVALID_TOKEN();
    const user = await this.store.users.findById(record.userId);
    if (user === null || user.deletedAt !== null) throw INVALID_TOKEN();

    // Checked before the link is used up, so a refused password can be replaced with another using the same link.
    if ((await this.passwords.breachCount(password)) > 0) throw breachedPassword('password');

    if (!(await this.store.passwordResets.consume(record.id, now))) throw INVALID_TOKEN();
    await this.store.users.update(user.id, {
      passwordHash: await hashPassword(password),
      // Receiving this mail shows the address is theirs.
      ...(user.emailVerifiedAt === null && { emailVerifiedAt: now }),
    });
    // Every device signs in again with the new password, and any other pending reset link is void.
    await this.store.refreshTokens.revokeAllForUser(user.id, now);
    await this.store.passwordResets.deleteForUser(user.id);
    await this.store.audit.record({ userId: user.id, action: 'auth.password_reset', ip: meta.ip });
    this.background(
      user.email,
      'Your EEE Circuit Studio password was changed',
      [
        `Hello ${user.displayName},`,
        '',
        'The password of your EEE Circuit Studio account was just changed with a reset link, and you were signed out everywhere.',
        'If this was not you, reset your password again now and check your e-mail account.',
      ].join('\n'),
    );
  }

  /** Mail a confirmation link. False when the address is already confirmed. */
  async sendVerification(user: UserRecord): Promise<boolean> {
    if (user.emailVerifiedAt !== null) return false;
    const now = this.now();
    const hourAgo = new Date(now.getTime() - 3_600_000);
    if (
      (await this.store.audit.countSince(user.id, 'auth.verification_sent', hourAgo)) >=
      VERIFY_MAILS_PER_HOUR
    )
      throw AppError.tooManyRequests();
    const raw = newOpaqueToken();
    await this.store.emailVerifications.deleteForUser(user.id);
    await this.store.emailVerifications.create({
      userId: user.id,
      tokenHash: sha256(raw),
      expiresAt: new Date(now.getTime() + this.verifyTtlMs),
    });
    await this.store.audit.record({ userId: user.id, action: 'auth.verification_sent', ip: null });
    this.background(
      user.email,
      'Confirm your e-mail address for EEE Circuit Studio',
      [
        `Hello ${user.displayName},`,
        '',
        'Please confirm that this is your e-mail address by opening this link:',
        '',
        `${this.appUrl}/verify-email?token=${raw}`,
        '',
        `The link works once and expires in ${Math.round(this.verifyTtlMs / 3_600_000)} hours.`,
        'If you did not create an account, you can ignore this message.',
      ].join('\n'),
    );
    return true;
  }

  async verifyEmail(token: string, meta: RequestMeta): Promise<void> {
    const now = this.now();
    const record = await this.store.emailVerifications.findByHash(sha256(token));
    if (record === null || record.usedAt !== null || record.expiresAt <= now) throw INVALID_TOKEN();
    if (!(await this.store.emailVerifications.consume(record.id, now))) throw INVALID_TOKEN();
    const user = await this.store.users.findById(record.userId);
    if (user === null || user.deletedAt !== null) throw INVALID_TOKEN();
    if (user.emailVerifiedAt === null) {
      await this.store.users.update(user.id, { emailVerifiedAt: now });
      await this.store.audit.record({
        userId: user.id,
        action: 'auth.email_verified',
        ip: meta.ip,
      });
    }
  }
}

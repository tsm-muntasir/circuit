import type { ChangePasswordRequest, UpdateProfileRequest } from '@eee/schemas';
import { randomUUID } from 'node:crypto';
import type { UserRecord } from '../domain/records';
import type { Store } from '../repositories/store';
import { noPasswordCheck } from '../security/breach';
import type { PasswordCheck } from '../security/breach';
import { hashPassword } from '../security/password';
import { AppError } from '../utils/errors';
import type { AuthService, RequestMeta, Session } from './auth.service';
import { breachedPassword } from './breached';
import {
  toFolderDto,
  toLabSessionDetail,
  toProgressDto,
  toProjectDetail,
  toUserDto,
  toVersionSummary,
} from './dto';

const WRONG_PASSWORD = (field: string): AppError =>
  AppError.validation([{ path: field, message: 'This is not your current password.' }]);

/** The signed-in user's own account: profile, password, data export and deletion (docs/05 section 3.2). */
export class AccountService {
  private readonly store: Store;
  private readonly auth: AuthService;
  private readonly now: () => Date;
  private readonly passwords: PasswordCheck;

  constructor(
    store: Store,
    auth: AuthService,
    now: () => Date = () => new Date(),
    passwords: PasswordCheck = noPasswordCheck,
  ) {
    this.store = store;
    this.auth = auth;
    this.now = now;
    this.passwords = passwords;
  }

  async updateProfile(user: UserRecord, patch: UpdateProfileRequest): Promise<UserRecord> {
    const updated = await this.store.users.update(user.id, {
      ...(patch.displayName !== undefined && { displayName: patch.displayName }),
      ...(patch.institution !== undefined && {
        institution: patch.institution === '' ? null : patch.institution,
      }),
      ...(patch.theme !== undefined && { theme: patch.theme }),
      ...(patch.symbolStandard !== undefined && { symbolStandard: patch.symbolStandard }),
    });
    if (updated === null)
      throw AppError.unauthorized('INVALID_TOKEN', 'This account no longer exists.');
    return updated;
  }

  /**
   * Change the password. Every session of the account ends, because one of them may be why the password is being
   * changed, and this device gets a new one.
   */
  async changePassword(
    user: UserRecord,
    request: ChangePasswordRequest,
    meta: RequestMeta,
  ): Promise<Session> {
    if (!(await this.auth.confirmPassword(user, request.currentPassword)))
      throw WRONG_PASSWORD('currentPassword');
    if ((await this.passwords.breachCount(request.newPassword)) > 0)
      throw breachedPassword('newPassword');
    const updated = await this.store.users.update(user.id, {
      passwordHash: await hashPassword(request.newPassword),
    });
    await this.store.refreshTokens.revokeAllForUser(user.id, this.now());
    await this.store.audit.record({
      userId: user.id,
      action: 'account.password_changed',
      ip: meta.ip,
    });
    return this.auth.startSession(updated ?? user, meta, randomUUID());
  }

  /**
   * Delete the account. It is marked deleted at once: it cannot sign in, its sessions end, and its data is no longer
   * served. The rows are purged after 30 days by a scheduled job (docs/05 section 3.2), which is not built yet.
   */
  async deleteAccount(user: UserRecord, password: string, meta: RequestMeta): Promise<void> {
    if (!(await this.auth.confirmPassword(user, password))) throw WRONG_PASSWORD('password');
    const at = this.now();
    await this.store.transaction(async (store) => {
      await store.users.update(user.id, { deletedAt: at });
      await store.refreshTokens.revokeAllForUser(user.id, at);
      await store.audit.record({ userId: user.id, action: 'account.deleted', ip: meta.ip });
    });
  }

  /** Everything stored about the user, as one JSON document (the right of access). The password hash is left out. */
  async exportData(user: UserRecord): Promise<Record<string, unknown>> {
    const [projects, versions, folders, progress, attempts, audit, labSessions] = await Promise.all(
      [
        this.store.projects.listAll(user.id),
        this.store.versions.listAllForOwner(user.id),
        this.store.folders.list(user.id),
        this.store.learning.listProgress(user.id),
        this.store.learning.listAttempts(user.id),
        this.store.audit.listForUser(user.id),
        this.store.labSessions.listAll(user.id),
      ],
    );
    return {
      format: 'eee-circuit-studio/account-export',
      formatVersion: 1,
      exportedAt: this.now().toISOString(),
      user: { ...toUserDto(user), lastLoginAt: user.lastLoginAt?.toISOString() ?? null },
      folders: folders.map(toFolderDto),
      projects: projects.map((p) => ({
        ...toProjectDetail(p),
        versions: versions
          .filter((v) => v.projectId === p.id)
          .map((v) => ({ ...toVersionSummary(v), document: v.document })),
      })),
      labSessions: labSessions.map(toLabSessionDetail),
      learningProgress: progress.map(toProgressDto),
      practiceAttempts: attempts.map((a) => ({
        problemId: a.problemId,
        seed: a.variantSeed,
        answer: a.answer.text,
        isCorrect: a.isCorrect,
        createdAt: a.createdAt.toISOString(),
      })),
      activity: audit.map((a) => ({ action: a.action, ip: a.ip, at: a.createdAt.toISOString() })),
    };
  }
}

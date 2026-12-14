import { z } from 'zod';

/**
 * Accounts, sessions and profile (docs/05-api-spec.md sections 3.1 and 3.2). Write schemas are strict:
 * an unknown field is a 422, so a typo in a client never passes silently.
 */

export const PASSWORD_MIN_LENGTH = 10;
/** Long enough for any passphrase, short enough that hashing it costs nothing extra. */
export const PASSWORD_MAX_LENGTH = 128;

/** Trimmed and lower-cased, so `Ann@Example.com` and `ann@example.com ` are one account. */
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, 'An e-mail address has at most 254 characters.')
  .pipe(z.email('Enter a valid e-mail address.'));

export const newPasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters.`)
  .max(PASSWORD_MAX_LENGTH, `Use at most ${PASSWORD_MAX_LENGTH} characters.`);

/** A password being checked, not chosen. Any length a real user might have chosen is accepted. */
const givenPasswordSchema = z.string().min(1, 'Enter your password.').max(1024);

export const displayNameSchema = z
  .string()
  .trim()
  .min(1, 'Enter a name.')
  .max(80, 'A name has at most 80 characters.');

export const registerRequestSchema = z.strictObject({
  email: emailSchema,
  password: newPasswordSchema,
  displayName: displayNameSchema,
});
export type RegisterRequest = z.infer<typeof registerRequestSchema>;

export const loginRequestSchema = z.strictObject({
  email: emailSchema,
  password: givenPasswordSchema,
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const THEMES = ['system', 'light', 'dark'] as const;
export const SYMBOL_STANDARDS = ['ANSI', 'IEC'] as const;
export const USER_ROLES = ['student', 'instructor', 'admin'] as const;

export const userSchema = z.object({
  id: z.string(),
  email: z.string(),
  displayName: z.string(),
  role: z.enum(USER_ROLES),
  institution: z.string().nullable(),
  theme: z.enum(THEMES),
  symbolStandard: z.enum(SYMBOL_STANDARDS),
  /** Whether the e-mail address has been confirmed by following the link sent to it. */
  emailVerified: z.boolean(),
  createdAt: z.string(),
});
export type User = z.infer<typeof userSchema>;

export const authResponseSchema = z.object({
  accessToken: z.string(),
  /** Seconds until the access token expires. */
  expiresIn: z.number().int().positive(),
  user: userSchema,
});
export type AuthResponse = z.infer<typeof authResponseSchema>;

export const updateProfileSchema = z
  .strictObject({
    displayName: displayNameSchema.optional(),
    institution: z.string().trim().max(120).nullable().optional(),
    theme: z.enum(THEMES).optional(),
    symbolStandard: z.enum(SYMBOL_STANDARDS).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Change at least one field.' });
export type UpdateProfileRequest = z.infer<typeof updateProfileSchema>;

export const changePasswordSchema = z.strictObject({
  currentPassword: givenPasswordSchema,
  newPassword: newPasswordSchema,
});
export type ChangePasswordRequest = z.infer<typeof changePasswordSchema>;

export const deleteAccountSchema = z.strictObject({
  password: givenPasswordSchema,
});
export type DeleteAccountRequest = z.infer<typeof deleteAccountSchema>;

/** The header that refresh and logout require, so a cross-site form cannot call them (docs/02 section 8). */
export const CSRF_HEADER = 'x-requested-with';
export const CSRF_HEADER_VALUE = 'eee-studio';

/** A password the user is choosing is checked as a new password. The token is opaque, so only its size is bounded. */
const emailTokenSchema = z.string().min(20).max(200);

export const forgotPasswordSchema = z.strictObject({ email: emailSchema });
export type ForgotPasswordRequest = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z.strictObject({
  token: emailTokenSchema,
  password: newPasswordSchema,
});
export type ResetPasswordRequest = z.infer<typeof resetPasswordSchema>;

export const verifyEmailSchema = z.strictObject({ token: emailTokenSchema });
export type VerifyEmailRequest = z.infer<typeof verifyEmailSchema>;

/** One signed-in device. `id` identifies the session for ending it; it is not a token. */
export const sessionSchema = z.object({
  id: z.string(),
  /** When the device last signed in or refreshed its session. */
  lastActiveAt: z.string(),
  expiresAt: z.string(),
  userAgent: z.string().nullable(),
  /** The session this request belongs to. */
  current: z.boolean(),
});
export type SessionInfo = z.infer<typeof sessionSchema>;

export const sessionParamsSchema = z.strictObject({ id: z.uuid('Not a valid id.') });

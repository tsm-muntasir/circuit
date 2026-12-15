import {
  CSRF_HEADER,
  CSRF_HEADER_VALUE,
  authResponseSchema,
  dashboardSummarySchema,
  draftSavedSchema,
  favoritesSchema,
  folderSchema,
  healthResponseSchema,
  labSavedSchema,
  labSessionDetailSchema,
  labSessionPageSchema,
  labSessionSummarySchema,
  lessonProgressSchema,
  noteSchema,
  practiceTopicScoreSchema,
  problemDetailsSchema,
  projectDetailSchema,
  projectPageSchema,
  projectSummarySchema,
  readyResponseSchema,
  recentToolSchema,
  runComparisonSchema,
  runDetailSchema,
  runSummarySchema,
  schematicDocumentSchema,
  sessionSchema,
  userSchema,
  versionResponseSchema,
  versionSummarySchema,
} from '@eee/schemas';
import type {
  AuthResponse,
  CreateRunRequest,
  ProblemDetails,
  UpdateProfileRequest,
  User,
} from '@eee/schemas';
import type { SchematicDocument } from '@eee/circuit-engine';
import type { BenchDocument } from '@eee/lab-core';
import { z } from 'zod';

/** Error carrying the server's problem+json body when there is one. */
export class ApiError extends Error {
  readonly status: number;
  readonly problem: ProblemDetails | undefined;
  /** The whole body, including extension members such as `currentRevision` on a 409. */
  readonly body: unknown;

  constructor(status: number, problem?: ProblemDetails, body?: unknown) {
    super(problem?.detail ?? problem?.title ?? `Request failed with status ${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.problem = problem;
    this.body = body;
  }

  /** The message for one field of a 422, if there is one. */
  fieldError(path: string): string | undefined {
    return this.problem?.errors?.find((e) => e.path === path)?.message;
  }
}

/** The request never reached the server, or no answer came back. */
export class NetworkError extends Error {
  constructor() {
    super('The server could not be reached. Check your connection and try again.');
    this.name = 'NetworkError';
  }
}

// `?.` so the module also loads outside Vite, in unit tests.
const BASE_URL: string = import.meta.env?.VITE_API_BASE_URL ?? '/api/v1';

/**
 * The access token lives in memory only (docs/02-architecture.md section 8): never in storage, where a script
 * injected into the page could read it. A reload starts without one and gets a new one from the refresh cookie.
 */
let accessToken: string | null = null;
let onSessionEnded: () => void = () => undefined;
let refreshing: Promise<AuthResponse | null> | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function hasAccessToken(): boolean {
  return accessToken !== null;
}

/** Called when a refresh fails: the session is over and the app should show the user as signed out. */
export function setSessionEndedHandler(handler: () => void): void {
  onSessionEnded = handler;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** Send the access token, and refresh it once if it has expired. */
  auth?: boolean;
}

async function send(path: string, options: RequestOptions): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json', ...options.headers };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.auth === true && accessToken !== null)
    headers['Authorization'] = `Bearer ${accessToken}`;
  try {
    return await fetch(`${BASE_URL}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      credentials: 'same-origin',
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new NetworkError();
  }
}

async function failure(response: Response): Promise<ApiError> {
  const body: unknown = await response.json().catch(() => undefined);
  const problem = problemDetailsSchema.safeParse(body);
  return new ApiError(response.status, problem.success ? problem.data : undefined, body);
}

/**
 * Exchange the refresh cookie for a new access token. Concurrent callers share one request, because two refreshes
 * with the same cookie look like a stolen token to the server.
 */
export function refreshSession(): Promise<AuthResponse | null> {
  refreshing ??= (async () => {
    try {
      const response = await send('/auth/refresh', {
        method: 'POST',
        headers: { [CSRF_HEADER]: CSRF_HEADER_VALUE },
      });
      if (!response.ok) {
        accessToken = null;
        return null;
      }
      const session = authResponseSchema.parse(await response.json());
      accessToken = session.accessToken;
      return session;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

async function request<T>(
  path: string,
  schema: z.ZodType<T> | null,
  options: RequestOptions = {},
): Promise<T> {
  let response = await send(path, options);
  if (response.status === 401 && options.auth === true) {
    // The access token has expired (they last 15 minutes). Get a new one and try once more.
    const session = await refreshSession();
    if (session === null) {
      onSessionEnded();
      throw await failure(response);
    }
    response = await send(path, options);
    if (response.status === 401) onSessionEnded();
  }
  if (!response.ok) throw await failure(response);
  if (schema === null || response.status === 204) return undefined as T;
  // Validate at the boundary: a changed server response fails loudly here, not deep in the UI.
  return schema.parse(await response.json());
}

const authed = (options: RequestOptions = {}): RequestOptions => ({ ...options, auth: true });
const query = (params: Record<string, string | number | boolean | undefined>): string => {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== '') as [
    string,
    string | number | boolean,
  ][];
  return entries.length === 0
    ? ''
    : `?${new URLSearchParams(entries.map(([k, v]) => [k, String(v)])).toString()}`;
};

const versionDetailSchema = versionSummarySchema.extend({ document: schematicDocumentSchema });
const attemptResultSchema = z.object({
  status: z.enum(['correct', 'incorrect', 'unreadable']),
  kind: z.string().optional(),
  message: z.string(),
  counted: z.boolean(),
});
export type AttemptResult = z.infer<typeof attemptResultSchema>;

export interface ProjectQuery {
  folderId?: string;
  q?: string;
  favorite?: boolean;
  trashed?: boolean;
  sort?: 'updatedAt' | 'name';
  page?: number;
  pageSize?: number;
}

export const api = {
  health: (signal?: AbortSignal) => request('/health', healthResponseSchema, { signal }),
  ready: (signal?: AbortSignal) => request('/ready', readyResponseSchema, { signal }),
  version: (signal?: AbortSignal) => request('/version', versionResponseSchema, { signal }),

  async register(email: string, password: string, displayName: string): Promise<AuthResponse> {
    const session = await request('/auth/register', authResponseSchema, {
      method: 'POST',
      body: { email, password, displayName },
    });
    accessToken = session.accessToken;
    return session;
  },
  async login(email: string, password: string): Promise<AuthResponse> {
    const session = await request('/auth/login', authResponseSchema, {
      method: 'POST',
      body: { email, password },
    });
    accessToken = session.accessToken;
    return session;
  },
  async logout(): Promise<void> {
    try {
      await request('/auth/logout', null, {
        method: 'POST',
        headers: { [CSRF_HEADER]: CSRF_HEADER_VALUE },
      });
    } finally {
      accessToken = null;
    }
  },

  /** Always succeeds from the caller's point of view: the answer does not say whether the address has an account. */
  forgotPassword: (email: string) =>
    request('/auth/forgot-password', null, { method: 'POST', body: { email } }),
  resetPassword: (token: string, password: string) =>
    request('/auth/reset-password', null, { method: 'POST', body: { token, password } }),
  verifyEmail: (token: string) =>
    request('/auth/verify-email', null, { method: 'POST', body: { token } }),
  sendVerification: () => request('/auth/send-verification', null, authed({ method: 'POST' })),
  listSessions: () => request('/auth/sessions', z.array(sessionSchema), authed()),
  endSession: (id: string) => request(`/auth/sessions/${id}`, null, authed({ method: 'DELETE' })),
  endOtherSessions: () =>
    request('/auth/sessions', z.object({ ended: z.number().int() }), authed({ method: 'DELETE' })),

  me: () => request('/users/me', userSchema, authed()),
  updateProfile: (patch: UpdateProfileRequest): Promise<User> =>
    request('/users/me', userSchema, authed({ method: 'PATCH', body: patch })),
  async changePassword(currentPassword: string, newPassword: string): Promise<AuthResponse> {
    const session = await request(
      '/users/me/change-password',
      authResponseSchema,
      authed({ method: 'POST', body: { currentPassword, newPassword } }),
    );
    accessToken = session.accessToken;
    return session;
  },
  async deleteAccount(password: string): Promise<void> {
    await request('/users/me', null, authed({ method: 'DELETE', body: { password } }));
    accessToken = null;
  },
  exportAccount: () => request('/users/me/export', z.record(z.string(), z.unknown()), authed()),

  listLabSessions: (q: { page?: number; pageSize?: number; experimentSlug?: string } = {}) =>
    request(`/lab/sessions${query({ ...q })}`, labSessionPageSchema, authed()),
  createLabSession: (body: {
    name?: string;
    experimentSlug?: string;
    mode?: 'learning' | 'assessment';
    document?: BenchDocument;
  }) => request('/lab/sessions', labSessionDetailSchema, authed({ method: 'POST', body })),
  getLabSession: (id: string, signal?: AbortSignal) =>
    request(`/lab/sessions/${id}`, labSessionDetailSchema, authed({ signal })),
  /** Throws an ApiError with status 409 when the session was saved somewhere else; `conflictRevision` reads the current revision. */
  saveLabDocument: (id: string, revision: number, document: BenchDocument) =>
    request(
      `/lab/sessions/${id}/document`,
      labSavedSchema,
      authed({ method: 'PUT', body: { document }, headers: { 'If-Match': `"${revision}"` } }),
    ),
  updateLabSession: (id: string, patch: { name?: string; mode?: 'learning' | 'assessment' }) =>
    request(
      `/lab/sessions/${id}`,
      labSessionSummarySchema,
      authed({ method: 'PATCH', body: patch }),
    ),
  deleteLabSession: (id: string) =>
    request(`/lab/sessions/${id}`, null, authed({ method: 'DELETE' })),

  listProjects: (q: ProjectQuery = {}) =>
    request(`/projects${query({ ...q })}`, projectPageSchema, authed()),
  createProject: (body: {
    name: string;
    document?: SchematicDocument;
    folderId?: string | null;
    description?: string | null;
  }) => request('/projects', projectDetailSchema, authed({ method: 'POST', body })),
  getProject: (id: string, signal?: AbortSignal) =>
    request(`/projects/${id}`, projectDetailSchema, authed({ signal })),
  updateProject: (
    id: string,
    patch: {
      name?: string;
      description?: string | null;
      folderId?: string | null;
      isFavorite?: boolean;
    },
  ) => request(`/projects/${id}`, projectSummarySchema, authed({ method: 'PATCH', body: patch })),
  trashProject: (id: string) => request(`/projects/${id}`, null, authed({ method: 'DELETE' })),
  deleteProjectForever: (id: string) =>
    request(`/projects/${id}?permanent=true`, null, authed({ method: 'DELETE' })),
  restoreProject: (id: string) =>
    request(`/projects/${id}/restore`, projectSummarySchema, authed({ method: 'POST' })),
  duplicateProject: (id: string) =>
    request(
      `/projects/${id}/duplicate`,
      projectSummarySchema,
      authed({ method: 'POST', body: {} }),
    ),
  /** Throws an ApiError with status 409 when someone else saved first; `conflictRevision` reads the current revision. */
  saveDraft: (id: string, revision: number, document: SchematicDocument) =>
    request(
      `/projects/${id}/draft`,
      draftSavedSchema,
      authed({ method: 'PUT', body: { document }, headers: { 'If-Match': `"${revision}"` } }),
    ),
  listVersions: (id: string) =>
    request(`/projects/${id}/versions`, z.array(versionSummarySchema), authed()),
  createVersion: (id: string, label?: string) =>
    request(
      `/projects/${id}/versions`,
      versionSummarySchema,
      authed({ method: 'POST', body: label === undefined || label === '' ? {} : { label } }),
    ),
  getVersion: (id: string, versionId: string) =>
    request(`/projects/${id}/versions/${versionId}`, versionDetailSchema, authed()),
  restoreVersion: (id: string, versionId: string) =>
    request(
      `/projects/${id}/versions/${versionId}/restore`,
      projectDetailSchema,
      authed({ method: 'POST' }),
    ),
  exportProject: (id: string) =>
    request(`/projects/${id}/export`, z.record(z.string(), z.unknown()), authed()),
  importProject: (file: unknown, name?: string) =>
    request(
      '/projects/import',
      projectDetailSchema,
      authed({ method: 'POST', body: name === undefined ? { file } : { file, name } }),
    ),

  listFolders: () => request('/folders', z.array(folderSchema), authed()),
  createFolder: (name: string, parentId: string | null = null) =>
    request('/folders', folderSchema, authed({ method: 'POST', body: { name, parentId } })),
  updateFolder: (id: string, patch: { name?: string; parentId?: string | null }) =>
    request(`/folders/${id}`, folderSchema, authed({ method: 'PATCH', body: patch })),
  deleteFolder: (id: string, cascade = false) =>
    request(`/folders/${id}${cascade ? '?cascade=true' : ''}`, null, authed({ method: 'DELETE' })),

  listRuns: (projectId: string) =>
    request(`/projects/${projectId}/simulations`, z.array(runSummarySchema), authed()),
  saveRun: (
    projectId: string,
    body: Omit<CreateRunRequest, 'options'> & { options?: Record<string, unknown> },
  ) =>
    request(
      `/projects/${projectId}/simulations`,
      runDetailSchema,
      authed({ method: 'POST', body }),
    ),
  getRun: (id: string) => request(`/simulations/${id}`, runDetailSchema, authed()),
  deleteRun: (id: string) => request(`/simulations/${id}`, null, authed({ method: 'DELETE' })),
  compareRun: (id: string) =>
    request(`/simulations/${id}/compare`, runComparisonSchema, authed({ method: 'POST' })),

  listNotes: (filter: { projectId?: string; lessonSlug?: string } = {}) =>
    request(`/notes${query({ ...filter })}`, z.array(noteSchema), authed()),
  createNote: (body: {
    title: string;
    body: string;
    projectId?: string | null;
    lessonSlug?: string | null;
  }) => request('/notes', noteSchema, authed({ method: 'POST', body })),
  updateNote: (id: string, patch: { title?: string; body?: string }) =>
    request(`/notes/${id}`, noteSchema, authed({ method: 'PATCH', body: patch })),
  deleteNote: (id: string) => request(`/notes/${id}`, null, authed({ method: 'DELETE' })),

  favorites: () => request('/favorites', favoritesSchema, authed()),
  setFavoriteTool: (toolId: string, on: boolean) =>
    request(`/favorites/tools/${toolId}`, null, authed({ method: on ? 'PUT' : 'DELETE' })),
  setFavoriteComponent: (componentType: string, on: boolean) =>
    request(
      `/favorites/components/${componentType}`,
      null,
      authed({ method: on ? 'PUT' : 'DELETE' }),
    ),
  recordToolUse: (toolId: string) =>
    request('/tools/use', null, authed({ method: 'POST', body: { toolId } })),
  recentTools: () => request('/tools/recent', z.array(recentToolSchema), authed()),
  dashboard: () => request('/dashboard/summary', dashboardSummarySchema, authed()),

  progress: () => request('/learning/progress', z.array(lessonProgressSchema), authed()),
  updateProgress: (slug: string, status: 'not_started' | 'in_progress' | 'completed') =>
    request(
      `/learning/progress/${slug}`,
      lessonProgressSchema,
      authed({ method: 'PUT', body: { status } }),
    ),
  attempt: (body: { template: string; unknown: string; seed: number; answer: string }) =>
    request('/practice/attempts', attemptResultSchema, authed({ method: 'POST', body })),
  scores: () => request('/practice/scores', z.array(practiceTopicScoreSchema), authed()),
};

/** The current revision from a 409 REVISION_CONFLICT, if that is what the error is. */
export function conflictRevision(error: unknown): number | undefined {
  if (!(error instanceof ApiError) || error.status !== 409) return undefined;
  const value = (error.body as { currentRevision?: unknown } | undefined)?.currentRevision;
  return typeof value === 'number' ? value : undefined;
}

/** A message for a person, whatever went wrong. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError || error instanceof NetworkError) return error.message;
  return 'Something went wrong. Try again.';
}

import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api } from './apiClient';

function mockFetch(status: number, body: unknown): void {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
    }),
  );
}

describe('api client', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns validated data', async () => {
    mockFetch(200, { status: 'ok', uptimeSeconds: 12 });
    await expect(api.health()).resolves.toEqual({ status: 'ok', uptimeSeconds: 12 });
  });

  it('throws ApiError carrying the problem body', async () => {
    mockFetch(503, {
      type: 'https://example.test/errors/not-ready',
      title: 'Service unavailable',
      status: 503,
      code: 'NOT_READY',
      detail: 'The database is not reachable.',
    });
    const error = await api.ready().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(503);
    expect((error as ApiError).problem?.code).toBe('NOT_READY');
  });

  it('rejects a response that does not match the schema', async () => {
    mockFetch(200, { status: 'maybe' });
    await expect(api.health()).rejects.toThrow();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installErrorReporting, reportError, resetErrorReporting } from './errorReporting';

const sentBodies = (send: ReturnType<typeof vi.fn>) =>
  send.mock.calls.map(([, init]) => JSON.parse((init as RequestInit).body as string));

describe('browser error reporting', () => {
  let send: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    resetErrorReporting();
    send = vi.fn(async () => new Response(null, { status: 204 }));
    window.history.replaceState(null, '', '/designer?project=secret-id#step');
  });
  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('sends the error and the page path, without the query or fragment', () => {
    const error = new TypeError('x is undefined');
    reportError(error, send as unknown as typeof fetch);
    expect(send).toHaveBeenCalledWith(
      '/api/v1/client-errors',
      expect.objectContaining({ method: 'POST', keepalive: true }),
    );
    const [body] = sentBodies(send);
    expect(body).toMatchObject({ name: 'TypeError', message: 'x is undefined', page: '/designer' });
    expect(JSON.stringify(body)).not.toContain('secret-id');
  });

  it('sends the same error once, and at most five per page load', () => {
    const fetchLike = send as unknown as typeof fetch;
    reportError(new Error('same'), fetchLike);
    reportError(new Error('same'), fetchLike);
    expect(send).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 10; i += 1) reportError(new Error(`error ${i}`), fetchLike);
    expect(send).toHaveBeenCalledTimes(5);
  });

  it('describes a thrown value that is not an Error', () => {
    reportError({ code: 42 }, send as unknown as typeof fetch);
    expect(sentBodies(send)[0]).toMatchObject({ name: 'NonError', message: '{"code":42}' });
  });

  it('never throws, even when sending fails', () => {
    const failing = vi.fn(() => {
      throw new Error('offline');
    });
    expect(() => reportError(new Error('x'), failing as unknown as typeof fetch)).not.toThrow();
  });

  it('reports uncaught errors and unhandled rejections once installed, and stops when removed', () => {
    // A private target: an error event on the real window would also reach the test runner's own handler.
    const target = new EventTarget();
    const stop = installErrorReporting(send as unknown as typeof fetch, target);
    target.dispatchEvent(new ErrorEvent('error', { error: new RangeError('bad index') }));
    const rejection = new Event('unhandledrejection') as PromiseRejectionEvent;
    Object.defineProperty(rejection, 'reason', { value: new Error('lost promise') });
    target.dispatchEvent(rejection);
    expect(sentBodies(send).map((b) => b.message)).toEqual(['bad index', 'lost promise']);
    stop();
    target.dispatchEvent(new ErrorEvent('error', { error: new Error('after stop') }));
    expect(send).toHaveBeenCalledTimes(2);
  });
});

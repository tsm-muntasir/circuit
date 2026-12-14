import { createHash } from 'node:crypto';
import { pino } from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { createLogMailer, createOutboxMailer } from '../src/mail/mailer';
import { createMemoryStore } from '../src/repositories/memory.store';
import { createPwnedPasswordCheck } from '../src/security/breach';
import { compareResults } from '../src/services/compare';
import { runPurge } from '../src/services/maintenance';

const logger = pino({ level: 'silent' });

describe('compareResults', () => {
  it('calls equal results identical, ignoring the engine version', () => {
    const a = { status: 'ok', engineVersion: '0.0.1', v: [1, 2.5, { x: 3 }] };
    const b = { status: 'ok', engineVersion: '0.0.2', v: [1, 2.5, { x: 3 }] };
    expect(compareResults(a, b)).toEqual({
      identical: true,
      maxRelativeDifference: 0,
      mismatches: [],
    });
  });

  it('accepts rounding-sized differences but reports how large they are', () => {
    const result = compareResults({ v: 1 }, { v: 1 + 1e-12 });
    expect(result.identical).toBe(true);
    expect(result.maxRelativeDifference).toBeGreaterThan(0);
    expect(result.maxRelativeDifference).toBeLessThan(1e-9);
  });

  it('accepts a value that should be zero being a rounding error away from zero', () => {
    expect(compareResults({ i: 0 }, { i: 3e-17 }).identical).toBe(true);
  });

  it('reports a difference beyond the tolerance with its path', () => {
    const result = compareResults({ a: { b: [1, 2, 3] } }, { a: { b: [1, 2.001, 3] } });
    expect(result.identical).toBe(false);
    expect(result.mismatches).toEqual([{ path: 'a.b[1]', then: 2, now: 2.001 }]);
    expect(result.maxRelativeDifference).toBeCloseTo(0.001 / 2.001, 9);
  });

  it('reports different lengths, missing keys and changed text', () => {
    expect(compareResults({ a: [1, 2] }, { a: [1] }).mismatches[0]).toMatchObject({
      path: 'a.length',
    });
    expect(compareResults({ a: 1 }, {}).mismatches[0]).toEqual({
      path: 'a',
      then: 1,
      now: undefined,
    });
    expect(compareResults({ s: 'x' }, { s: 'y' }).mismatches[0]).toEqual({
      path: 's',
      then: 'x',
      now: 'y',
    });
    expect(compareResults(null, 1).mismatches[0]).toMatchObject({ path: '(result)' });
  });

  it('lists at most ten differences', () => {
    const a = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`k${i}`, i]));
    const b = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`k${i}`, i + 1]));
    const result = compareResults(a, b);
    expect(result.identical).toBe(false);
    expect(result.mismatches).toHaveLength(10);
  });
});

describe('breached-password check', () => {
  const sha = (p: string) => createHash('sha1').update(p).digest('hex').toUpperCase();

  it('sends only the first five characters of the hash, and finds the password in the answer', async () => {
    const hash = sha('password1');
    const fetchImpl = vi.fn(
      async () =>
        new Response(`0000000000000000000000000000000000A:0\r\n${hash.slice(5)}:12345\r\nFFFFF:1`, {
          status: 200,
        }),
    );
    const check = createPwnedPasswordCheck({ logger, fetchImpl });
    expect(await check.breachCount('password1')).toBe(12345);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`);
    expect(url).not.toContain(hash.slice(5));
    expect((init.headers as Record<string, string>)['Add-Padding']).toBe('true');
  });

  it('says 0 for a password that is not listed, including padding entries', async () => {
    const fetchImpl = vi.fn(async () => new Response('ABCDEF:0\r\n123456:3', { status: 200 }));
    expect(await createPwnedPasswordCheck({ logger, fetchImpl }).breachCount('x')).toBe(0);
  });

  it('lets the password through when the service is down or slow', async () => {
    const down = vi.fn(async () => {
      throw new Error('offline');
    });
    expect(await createPwnedPasswordCheck({ logger, fetchImpl: down }).breachCount('x')).toBe(0);
    const bad = vi.fn(async () => new Response('', { status: 503 }));
    expect(await createPwnedPasswordCheck({ logger, fetchImpl: bad }).breachCount('x')).toBe(0);
  });
});

describe('mailers', () => {
  it('keeps what was sent in the outbox', async () => {
    const outbox = createOutboxMailer();
    await outbox.send({ to: 'a@b.co', subject: 'S', text: 'T' });
    expect(outbox.sent).toEqual([{ to: 'a@b.co', subject: 'S', text: 'T' }]);
  });

  it('logs that a message was dropped, without its text unless asked', async () => {
    const warn = vi.fn();
    const log = { ...logger, warn } as unknown as typeof logger;
    await createLogMailer(log).send({
      to: 'a@b.co',
      subject: 'Reset',
      text: 'https://secret/link',
    });
    expect(warn.mock.calls[0]![0]).toEqual({ to: 'a@b.co', subject: 'Reset' });
    await createLogMailer(log, { logBody: true }).send({
      to: 'a@b.co',
      subject: 'Reset',
      text: 'body',
    });
    expect(warn.mock.calls[1]![0]).toMatchObject({ text: 'body' });
  });
});

describe('purge', () => {
  it('runs against the store and returns what it removed', async () => {
    const store = createMemoryStore();
    const user = await store.users.create({ email: 'a@b.co', passwordHash: 'h', displayName: 'A' });
    if (user === 'duplicate') throw new Error('duplicate');
    await store.users.update(user.id, { deletedAt: new Date('2026-01-01T00:00:00Z') });
    const counts = await runPurge(store, logger, 30, new Date('2026-03-01T00:00:00Z'));
    expect(counts.users).toBe(1);
    expect(await store.users.findById(user.id)).toBeNull();
  });
});

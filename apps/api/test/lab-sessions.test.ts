import { applyEdit, createBench } from '@eee/lab-core';
import type { BenchDocument, Edit } from '@eee/lab-core';
import { labSessionDetailSchema, labSessionPageSchema, problemDetailsSchema } from '@eee/schemas';
import { describe, expect, it } from 'vitest';
import { harness } from './harness';
import request from 'supertest';

const NOW = '2026-12-14T00:00:00.000Z';

function bench(...edits: Edit[]): BenchDocument {
  let doc = createBench('doc-1', 'Ohm bench', NOW);
  for (const edit of edits) doc = applyEdit(doc, edit).doc;
  return doc;
}

describe('lab sessions', () => {
  it('creates an empty bench, lists it without its document, and opens it whole', async () => {
    const h = harness();
    const api = h.as((await h.signUp()).token);
    const made = await api.post('/lab/sessions', { name: 'Week 1' });
    expect(made.status).toBe(201);
    const detail = labSessionDetailSchema.parse(made.body);
    expect(detail).toMatchObject({
      name: 'Week 1',
      mode: 'learning',
      status: 'in-progress',
      revision: 1,
      partCount: 0,
    });
    expect(detail.document.boards).toHaveLength(1);
    expect(made.headers.etag).toBe('"1"');

    const list = await api.get('/lab/sessions');
    const page = labSessionPageSchema.parse(list.body);
    expect(page.total).toBe(1);
    expect(page.data[0]).not.toHaveProperty('document');

    const opened = await api.get(`/lab/sessions/${detail.id}`);
    expect(labSessionDetailSchema.parse(opened.body).document).toEqual(detail.document);
  });

  it('creates from a document the browser had, and for an experiment, in assessment mode', async () => {
    const h = harness();
    const api = h.as((await h.signUp()).token);
    const document = bench({ type: 'add', objectType: 'resistor', x: 10, y: 10 });
    const made = await api.post('/lab/sessions', {
      document,
      experimentSlug: 'ohms-law',
      mode: 'assessment',
    });
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({
      name: 'Ohm bench',
      experimentSlug: 'ohms-law',
      mode: 'assessment',
      partCount: 1,
    });
    const filtered = await api.get('/lab/sessions?experimentSlug=ohms-law');
    expect(filtered.body.total).toBe(1);
    expect((await api.get('/lab/sessions?experimentSlug=other')).body.total).toBe(0);
  });

  it('autosaves with If-Match, and a stale save is a 409 that carries the current revision', async () => {
    const h = harness();
    const api = h.as((await h.signUp()).token);
    const { id } = (await api.post('/lab/sessions', {})).body as { id: string };
    const document = bench({ type: 'add', objectType: 'led', x: 0, y: 0 });

    const saved = await api
      .put(`/lab/sessions/${id}/document`, { document })
      .set('If-Match', '"1"');
    expect(saved.status).toBe(200);
    expect(saved.body.revision).toBe(2);
    expect(saved.headers.etag).toBe('"2"');
    expect((await api.get(`/lab/sessions/${id}`)).body.partCount).toBe(1);

    const stale = await api
      .put(`/lab/sessions/${id}/document`, { document })
      .set('If-Match', '"1"');
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ code: 'REVISION_CONFLICT', currentRevision: 2 });
    problemDetailsSchema.parse(stale.body);

    expect((await api.put(`/lab/sessions/${id}/document`, { document })).status).toBe(428);
    expect(
      (await api.put(`/lab/sessions/${id}/document`, { document }).set('If-Match', 'x')).status,
    ).toBe(400);
  });

  it('refuses a document that is not a valid bench, with the reason', async () => {
    const h = harness();
    const api = h.as((await h.signUp()).token);
    const { id } = (await api.post('/lab/sessions', {})).body as { id: string };
    const bad = JSON.parse(
      JSON.stringify(bench({ type: 'add', objectType: 'resistor', x: 0, y: 0 })),
    ) as BenchDocument;
    bad.parts[0]!.type = 'flux-capacitor';
    const res = await api
      .put(`/lab/sessions/${id}/document`, { document: bad })
      .set('If-Match', '"1"');
    expect(res.status).toBe(422);
    expect(JSON.stringify(res.body.errors)).toMatch(/Unknown type/);
    expect((await api.get(`/lab/sessions/${id}`)).body.revision).toBe(1);
  });

  it('renames and changes the mode, and refuses an empty change', async () => {
    const h = harness();
    const api = h.as((await h.signUp()).token);
    const { id } = (await api.post('/lab/sessions', {})).body as { id: string };
    const patched = await api.patch(`/lab/sessions/${id}`, { name: 'Ohm', mode: 'assessment' });
    expect(patched.status).toBe(200);
    expect(patched.body).toMatchObject({ name: 'Ohm', mode: 'assessment' });
    expect((await api.patch(`/lab/sessions/${id}`, {})).status).toBe(422);
  });

  it('deletes', async () => {
    const h = harness();
    const api = h.as((await h.signUp()).token);
    const { id } = (await api.post('/lab/sessions', {})).body as { id: string };
    expect((await api.delete(`/lab/sessions/${id}`)).status).toBe(204);
    expect((await api.get(`/lab/sessions/${id}`)).status).toBe(404);
    expect((await api.delete(`/lab/sessions/${id}`)).status).toBe(404);
  });

  it("answers another user's session exactly as a missing one", async () => {
    const h = harness();
    const ann = await h.signUp();
    const bob = await h.signUp('bob@example.com', 'Bob');
    const { id } = (await h.as(ann.token).post('/lab/sessions', { name: 'Private' })).body as {
      id: string;
    };
    const missing = '11111111-1111-4111-8111-111111111111';
    const document = bench();
    for (const attempt of [
      h.as(bob.token).get(`/lab/sessions/${id}`),
      h.as(bob.token).put(`/lab/sessions/${id}/document`, { document }).set('If-Match', '"1"'),
      h.as(bob.token).patch(`/lab/sessions/${id}`, { name: 'x' }),
      h.as(bob.token).delete(`/lab/sessions/${id}`),
    ]) {
      expect((await attempt).status).toBe(404);
    }
    expect((await h.as(bob.token).get(`/lab/sessions/${missing}`)).status).toBe(404);
    expect((await h.as(bob.token).get('/lab/sessions')).body.total).toBe(0);
    expect((await h.as(ann.token).get(`/lab/sessions/${id}`)).body.name).toBe('Private');
  });

  it('needs a signed-in user, and a valid id', async () => {
    const h = harness();
    expect((await request(h.app).get('/api/v1/lab/sessions')).status).toBe(401);
    expect((await request(h.app).post('/api/v1/lab/sessions').send({})).status).toBe(401);
    const api = h.as((await h.signUp()).token);
    expect((await api.get('/lab/sessions/not-an-id')).status).toBe(422);
  });

  it('limits how many sessions a user keeps', async () => {
    const h = harness({ config: { MAX_LAB_SESSIONS_PER_USER: 2 } });
    const api = h.as((await h.signUp()).token);
    expect((await api.post('/lab/sessions', {})).status).toBe(201);
    expect((await api.post('/lab/sessions', {})).status).toBe(201);
    const third = await api.post('/lab/sessions', {});
    expect(third.status).toBe(409);
    expect(third.body.code).toBe('LAB_SESSION_LIMIT');
  });

  it('is part of the data export, and is absent when the module is off', async () => {
    const h = harness();
    const ann = await h.signUp();
    const api = h.as(ann.token);
    await api.post('/lab/sessions', { name: 'Exported' });
    const exported = await api.get('/users/me/export');
    expect(exported.status).toBe(200);
    expect(exported.body.labSessions).toHaveLength(1);
    expect(exported.body.labSessions[0].name).toBe('Exported');

    const off = harness({ config: { VIRTUAL_LAB: false } });
    expect((await request(off.app).get('/api/v1/lab/sessions')).status).toBe(404);
    expect((await request(off.app).post('/api/v1/lab/sessions').send({})).status).toBe(404);
  });
});

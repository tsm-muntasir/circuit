import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { dashboardSummarySchema, noteSchema } from '@eee/schemas';
import { createVoltageDividerDocument } from '@eee/circuit-engine';
import type { AppConfig } from '../src/app';
import { harness } from './harness';

describe('notes', () => {
  it('creates, lists, edits and deletes a note on a lesson', async () => {
    const h = harness();
    const api = h.as((await h.signUp()).token);
    const made = await api.post('/notes', {
      title: 'Thevenin',
      body: 'Remove the load first.',
      lessonSlug: 'thevenin',
    });
    expect(made.status).toBe(201);
    expect(noteSchema.parse(made.body)).toMatchObject({ lessonSlug: 'thevenin', projectId: null });

    const list = await api.get('/notes?lessonSlug=thevenin');
    expect(list.body).toHaveLength(1);
    expect((await api.get('/notes?lessonSlug=norton')).body).toEqual([]);

    const edited = await api.patch(`/notes/${made.body.id}`, {
      body: 'Remove the load, then find Voc.',
    });
    expect(edited.status).toBe(200);
    expect(edited.body).toMatchObject({
      title: 'Thevenin',
      body: 'Remove the load, then find Voc.',
    });

    expect((await api.delete(`/notes/${made.body.id}`)).status).toBe(204);
    expect((await api.get('/notes')).body).toEqual([]);
    expect((await api.delete(`/notes/${made.body.id}`)).status).toBe(404);
  });

  it('attaches a note to one of the user’s projects, and only that', async () => {
    const h = harness();
    const ann = await h.signUp();
    const bob = await h.signUp('bob@example.com', 'Bob');
    const project = (await h.as(ann.token).post('/projects', { name: 'P' })).body;
    const ok = await h
      .as(ann.token)
      .post('/notes', { title: 'T', body: 'B', projectId: project.id });
    expect(ok.status).toBe(201);
    expect((await h.as(ann.token).get(`/notes?projectId=${project.id}`)).body).toHaveLength(1);
    const stolen = await h
      .as(bob.token)
      .post('/notes', { title: 'T', body: 'B', projectId: project.id });
    expect(stolen.status).toBe(422);
    expect(stolen.body.errors[0].path).toBe('projectId');
  });

  it('refuses a note on both a project and a lesson, an empty title, and unknown fields', async () => {
    const h = harness();
    const api = h.as((await h.signUp()).token);
    const both = await api.post('/notes', {
      title: 'T',
      body: 'B',
      projectId: '7d444840-9dc0-41b2-a5b4-6c1f7a1e2f3a',
      lessonSlug: 'thevenin',
    });
    expect(both.status).toBe(422);
    expect((await api.post('/notes', { title: '  ', body: 'B' })).status).toBe(422);
    expect((await api.post('/notes', { title: 'T', body: 'B', color: 'red' })).status).toBe(422);
    expect((await api.patch('/notes/7d444840-9dc0-41b2-a5b4-6c1f7a1e2f3a', {})).status).toBe(422);
  });

  it('keeps one user’s notes from another, and stops at the limit', async () => {
    const h = harness({ config: { MAX_NOTES_PER_USER: 2 } as Partial<AppConfig> });
    const ann = h.as((await h.signUp()).token);
    const bob = h.as((await h.signUp('bob@example.com', 'Bob')).token);
    const note = (await ann.post('/notes', { title: 'Mine', body: '' })).body;
    expect((await bob.get('/notes')).body).toEqual([]);
    expect((await bob.patch(`/notes/${note.id}`, { title: 'Stolen' })).status).toBe(404);
    expect((await bob.delete(`/notes/${note.id}`)).status).toBe(404);
    expect((await ann.get('/notes')).body[0].title).toBe('Mine');

    await ann.post('/notes', { title: 'Two', body: '' });
    const over = await ann.post('/notes', { title: 'Three', body: '' });
    expect(over.status).toBe(409);
    expect(over.body.code).toBe('NOTE_LIMIT');
  });

  it('needs a signed-in user', async () => {
    const h = harness();
    expect((await request(h.app).get('/api/v1/notes')).status).toBe(401);
  });
});

describe('favourites and recent tools', () => {
  it('adds and removes favourite tools and components, and repeating changes nothing', async () => {
    const h = harness();
    const api = h.as((await h.signUp()).token);
    for (let i = 0; i < 2; i += 1) {
      expect((await api.put('/favorites/tools/calc.ohm')).status).toBe(204);
      expect((await api.put('/favorites/components/resistor')).status).toBe(204);
    }
    expect((await api.get('/favorites')).body).toEqual({
      tools: ['calc.ohm'],
      components: ['resistor'],
    });
    for (let i = 0; i < 2; i += 1) {
      expect((await api.delete('/favorites/tools/calc.ohm')).status).toBe(204);
      expect((await api.delete('/favorites/components/resistor')).status).toBe(204);
    }
    expect((await api.get('/favorites')).body).toEqual({ tools: [], components: [] });
  });

  it('refuses ids that are not tools or components', async () => {
    const h = harness();
    const api = h.as((await h.signUp()).token);
    expect((await api.put('/favorites/tools/Not%20A%20Tool')).status).toBe(422);
    expect((await api.put('/favorites/components/flux_capacitor')).status).toBe(422);
    expect((await api.put('/favorites/components/BAD')).status).toBe(422);
  });

  it('counts uses and lists the most recent first', async () => {
    const h = harness();
    const api = h.as((await h.signUp()).token);
    for (const toolId of ['calc.ohm', 'calc.rc', 'calc.ohm']) {
      h.clock.now = new Date(h.clock.now.getTime() + 1000);
      expect((await api.post('/tools/use', { toolId })).status).toBe(204);
    }
    const recent = (await api.get('/tools/recent')).body as { toolId: string; useCount: number }[];
    expect(recent.map((r) => [r.toolId, r.useCount])).toEqual([
      ['calc.ohm', 2],
      ['calc.rc', 1],
    ]);
    expect((await api.post('/tools/use', { toolId: 'NOT OK' })).status).toBe(422);
  });

  it('keeps each user’s favourites apart', async () => {
    const h = harness();
    const ann = h.as((await h.signUp()).token);
    const bob = h.as((await h.signUp('bob@example.com', 'Bob')).token);
    await ann.put('/favorites/tools/calc.ohm');
    expect((await bob.get('/favorites')).body.tools).toEqual([]);
  });
});

describe('dashboard summary', () => {
  it('collects the numbers and lists the dashboard shows', async () => {
    const h = harness();
    const ann = h.as((await h.signUp()).token);
    const empty = dashboardSummarySchema.parse((await ann.get('/dashboard/summary')).body);
    expect(empty).toMatchObject({
      circuitCount: 0,
      noteCount: 0,
      recentProjects: [],
      savedSimulations: [],
      recentTools: [],
      favoriteTools: [],
    });

    const project = (
      await ann.post('/projects', { name: 'Divider', document: createVoltageDividerDocument().doc })
    ).body;
    await ann.post('/notes', { title: 'N', body: '' });
    await ann.put('/favorites/tools/calc.ohm');
    await ann.post('/tools/use', { toolId: 'calc.ohm' });
    await ann.post(`/projects/${project.id}/simulations`, { kind: 'dc' });

    const summary = dashboardSummarySchema.parse((await ann.get('/dashboard/summary')).body);
    expect(summary.circuitCount).toBe(1);
    expect(summary.noteCount).toBe(1);
    expect(summary.recentProjects.map((p) => p.name)).toEqual(['Divider']);
    expect(summary.savedSimulations).toHaveLength(1);
    expect(summary.savedSimulations[0]).toMatchObject({
      kind: 'dc',
      projectName: 'Divider',
      verified: true,
    });
    expect(summary.favoriteTools).toEqual(['calc.ohm']);
    expect(summary.recentTools[0]).toMatchObject({ toolId: 'calc.ohm', useCount: 1 });
  });

  it('needs a signed-in user', async () => {
    const h = harness();
    expect((await request(h.app).get('/api/v1/dashboard/summary')).status).toBe(401);
  });
});

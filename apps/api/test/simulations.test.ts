import {
  createEmptyDocument,
  createRcStepDocument,
  createVoltageDividerDocument,
} from '@eee/circuit-engine';
import { runComparisonSchema, runDetailSchema, runSummarySchema } from '@eee/schemas';
import { describe, expect, it } from 'vitest';
import type { AppConfig } from '../src/app';
import { harness } from './harness';

const divider = createVoltageDividerDocument().doc;
const rc = createRcStepDocument().doc;

async function setup(config: Partial<AppConfig> = {}, doc = divider) {
  const h = harness({ config });
  const ann = await h.signUp();
  const api = h.as(ann.token);
  const project = (await api.post('/projects', { name: 'Divider', document: doc })).body as {
    id: string;
  };
  return { h, ann, api, projectId: project.id };
}

describe('saving a run', () => {
  it('solves on the server, keeps the circuit as a version, and returns the whole run', async () => {
    const { api, projectId } = await setup();
    const res = await api.post(`/projects/${projectId}/simulations`, { kind: 'dc' });
    expect(res.status).toBe(201);
    const run = runDetailSchema.parse(res.body);
    expect(run).toMatchObject({ kind: 'dc', status: 'completed', verified: true, projectId });
    expect(run.engineVersion).toMatch(/\d/);
    expect(run.versionId).not.toBeNull();
    expect((run.result as { status: string }).status).toBe('ok');
    // 10 V across 1 kΩ + 2 kΩ: V(n2) = 6.667 V, found by the server and not sent by the browser.
    expect(JSON.stringify(run.result)).toContain('6.66');

    const versions = await api.get(`/projects/${projectId}/versions`);
    expect(versions.body).toHaveLength(1);
    expect(versions.body[0]).toMatchObject({ id: run.versionId, kind: 'auto', label: 'Saved run' });
  });

  it('reuses the version while the circuit has not changed, and makes a new one when it has', async () => {
    const { api, projectId } = await setup();
    const a = (await api.post(`/projects/${projectId}/simulations`, { kind: 'dc' })).body;
    const b = (await api.post(`/projects/${projectId}/simulations`, { kind: 'dc' })).body;
    expect(b.versionId).toBe(a.versionId);
    expect((await api.get(`/projects/${projectId}/versions`)).body).toHaveLength(1);

    const draft = (await api.get(`/projects/${projectId}`)).body;
    const edited = structuredClone(draft.draft);
    edited.meta.name = 'Renamed';
    const saved = await api
      .put(`/projects/${projectId}/draft`, { document: edited })
      .set('If-Match', `"${draft.draftRevision}"`);
    expect(saved.status).toBe(200);
    const c = (await api.post(`/projects/${projectId}/simulations`, { kind: 'dc' })).body;
    expect(c.versionId).not.toBe(a.versionId);
  });

  it('runs a transient analysis with its options, and keeps them', async () => {
    const { api, projectId } = await setup({}, rc);
    const options = { stopTime: 0.005, timeStep: 2e-5, initial: 'zero' };
    const res = await api.post(`/projects/${projectId}/simulations`, {
      kind: 'transient',
      options,
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ kind: 'transient', status: 'completed', verified: true });
    expect(res.body.config).toEqual({ options });
  });

  it('can be made from a saved version instead of the draft', async () => {
    const { api, projectId } = await setup();
    const version = (await api.post(`/projects/${projectId}/versions`, { label: 'baseline' })).body;
    const res = await api.post(`/projects/${projectId}/simulations`, {
      kind: 'dc',
      versionId: version.id,
    });
    expect(res.status).toBe(201);
    expect(res.body.versionId).toBe(version.id);
    const unknown = await api.post(`/projects/${projectId}/simulations`, {
      kind: 'dc',
      versionId: '7d444840-9dc0-41b2-a5b4-6c1f7a1e2f3a',
    });
    expect(unknown.status).toBe(404);
  });

  it('keeps a circuit that cannot be solved as a failed run with the engine’s diagnostics', async () => {
    const { api, projectId } = await setup(
      {},
      createEmptyDocument('d', 'Empty', '2026-01-01T00:00:00.000Z'),
    );
    const res = await api.post(`/projects/${projectId}/simulations`, { kind: 'dc' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: 'failed', verified: null });
    expect(res.body.diagnostics.length).toBeGreaterThan(0);
  });

  it('asks for the name of a theorem or method', async () => {
    const { api, projectId } = await setup();
    const res = await api.post(`/projects/${projectId}/simulations`, { kind: 'theorem' });
    expect(res.status).toBe(422);
    expect(res.body.errors[0].path).toBe('name');
  });

  it('refuses a bad option with a 422 before storing anything', async () => {
    const { api, projectId } = await setup({}, rc);
    const res = await api.post(`/projects/${projectId}/simulations`, {
      kind: 'transient',
      options: { stopTime: -1, timeStep: 1e-3, initial: 'zero' },
    });
    expect(res.status).toBe(422);
    expect((await api.get(`/projects/${projectId}/simulations`)).body).toEqual([]);
  });

  it('stops at the limit of runs per project, and at a result that is too large', async () => {
    const limited = await setup({ MAX_RUNS_PER_PROJECT: 1 });
    expect(
      (await limited.api.post(`/projects/${limited.projectId}/simulations`, { kind: 'dc' })).status,
    ).toBe(201);
    const over = await limited.api.post(`/projects/${limited.projectId}/simulations`, {
      kind: 'dc',
    });
    expect(over.status).toBe(409);
    expect(over.body.code).toBe('RUN_LIMIT');

    const small = await setup({ MAX_RESULT_BYTES: 200 });
    const big = await small.api.post(`/projects/${small.projectId}/simulations`, { kind: 'dc' });
    expect(big.status).toBe(409);
    expect(big.body.code).toBe('RESULT_TOO_LARGE');
  });
});

describe('listing, reading and deleting runs', () => {
  it('lists newest first without results, and reads one whole', async () => {
    const { api, projectId } = await setup();
    const first = (await api.post(`/projects/${projectId}/simulations`, { kind: 'dc' })).body;
    const second = (await api.post(`/projects/${projectId}/simulations`, { kind: 'dc' })).body;
    const list = await api.get(`/projects/${projectId}/simulations`);
    expect(list.status).toBe(200);
    expect(list.body.map((r: { id: string }) => r.id).sort()).toEqual([first.id, second.id].sort());
    for (const r of list.body) {
      runSummarySchema.parse(r);
      expect(r).not.toHaveProperty('result');
    }
    const one = await api.get(`/simulations/${first.id}`);
    expect(runDetailSchema.parse(one.body).result).toEqual(first.result);
  });

  it('deletes a run, once', async () => {
    const { api, projectId } = await setup();
    const run = (await api.post(`/projects/${projectId}/simulations`, { kind: 'dc' })).body;
    expect((await api.delete(`/simulations/${run.id}`)).status).toBe(204);
    expect((await api.get(`/simulations/${run.id}`)).status).toBe(404);
    expect((await api.delete(`/simulations/${run.id}`)).status).toBe(404);
  });

  it('is invisible to other users, and to a project in the trash', async () => {
    const { h, api, projectId } = await setup();
    const run = (await api.post(`/projects/${projectId}/simulations`, { kind: 'dc' })).body;
    const bob = await h.signUp('bob@example.com', 'Bob');
    const asBob = h.as(bob.token);
    expect((await asBob.get(`/simulations/${run.id}`)).status).toBe(404);
    expect((await asBob.delete(`/simulations/${run.id}`)).status).toBe(404);
    expect((await asBob.post(`/simulations/${run.id}/compare`)).status).toBe(404);
    expect((await asBob.get(`/projects/${projectId}/simulations`)).status).toBe(404);
    expect((await asBob.post(`/projects/${projectId}/simulations`, { kind: 'dc' })).status).toBe(
      404,
    );

    await api.delete(`/projects/${projectId}`);
    expect((await api.get(`/projects/${projectId}/simulations`)).status).toBe(404);
    expect((await api.post(`/projects/${projectId}/simulations`, { kind: 'dc' })).status).toBe(404);
  });

  it('needs a signed-in user', async () => {
    const { h } = await setup();
    const { default: request } = await import('supertest');
    expect(
      (await request(h.app).get('/api/v1/simulations/7d444840-9dc0-41b2-a5b4-6c1f7a1e2f3a')).status,
    ).toBe(401);
  });
});

describe('solving a saved run again (NFR-17)', () => {
  it('gives the same answer from the same circuit, and says the engine is the same', async () => {
    const { api, projectId } = await setup({}, rc);
    const run = (
      await api.post(`/projects/${projectId}/simulations`, {
        kind: 'transient',
        options: { stopTime: 0.005, timeStep: 2e-5, initial: 'zero' },
      })
    ).body;
    const res = await api.post(`/simulations/${run.id}/compare`);
    expect(res.status).toBe(200);
    const cmp = runComparisonSchema.parse(res.body);
    expect(cmp).toMatchObject({
      runId: run.id,
      identical: true,
      sameEngineVersion: true,
      engineVersionThen: run.engineVersion,
      verifiedThen: true,
      verifiedNow: true,
      mismatches: [],
    });
    expect(cmp.maxRelativeDifference).toBe(0);
  });

  it('still uses the circuit as it was when the draft has since changed', async () => {
    const { api, projectId } = await setup();
    const run = (await api.post(`/projects/${projectId}/simulations`, { kind: 'dc' })).body;
    const draft = (await api.get(`/projects/${projectId}`)).body;
    const emptied = createEmptyDocument('d', 'Now empty', '2026-01-01T00:00:00.000Z');
    await api
      .put(`/projects/${projectId}/draft`, { document: emptied })
      .set('If-Match', `"${draft.draftRevision}"`);
    expect((await api.post(`/simulations/${run.id}/compare`)).body.identical).toBe(true);
  });

  it('reports what differs when the stored result is not what the engine gives now', async () => {
    const { h, ann, api, projectId } = await setup();
    const run = (await api.post(`/projects/${projectId}/simulations`, { kind: 'dc' })).body;
    // As if an older engine had produced a different answer and another version number.
    const altered = structuredClone(run.result) as {
      nodeVoltages: Record<string, number>;
      engineVersion: string;
    };
    const node = Object.keys(altered.nodeVoltages).find((n) => n !== '0')!;
    altered.nodeVoltages[node] = altered.nodeVoltages[node]! * 1.001;
    altered.engineVersion = '0.0.0-old';
    const tampered = await h.store.runs.create(ann.user.id, {
      projectId,
      versionId: run.versionId,
      userId: ann.user.id,
      kind: 'dc',
      status: 'completed',
      config: run.config,
      result: altered,
      diagnostics: [],
      engineVersion: '0.0.0-old',
      verified: true,
      durationMs: 1,
    });
    const cmp = (await api.post(`/simulations/${tampered!.id}/compare`)).body;
    expect(cmp).toMatchObject({
      identical: false,
      sameEngineVersion: false,
      engineVersionThen: '0.0.0-old',
    });
    expect(cmp.mismatches[0].path).toBe(`nodeVoltages.${node}`);
    expect(cmp.maxRelativeDifference).toBeGreaterThan(5e-4);
  });

  it('explains when the saved version is gone', async () => {
    const { h, ann, api, projectId } = await setup();
    const run = (await api.post(`/projects/${projectId}/simulations`, { kind: 'dc' })).body;
    const orphan = await h.store.runs.create(ann.user.id, {
      projectId,
      versionId: null,
      userId: ann.user.id,
      kind: 'dc',
      status: 'completed',
      config: run.config,
      result: run.result,
      diagnostics: [],
      engineVersion: run.engineVersion,
      verified: true,
      durationMs: 1,
    });
    const res = await api.post(`/simulations/${orphan!.id}/compare`);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('VERSION_GONE');
  });
});

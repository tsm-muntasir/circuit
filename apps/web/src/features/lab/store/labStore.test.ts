import { compile, createRcStepDocument, createVoltageDividerDocument } from '@eee/circuit-engine';
import { beforeEach, describe, expect, it } from 'vitest';
import { runAnalysis } from '../../analysis/logic/run';
import type { AnalysisClient } from '../../analysis/worker/analysisClient';
import { createLabStore } from './labStore';

const inline: AnalysisClient = {
  run: (circuit, request) => Promise.resolve(runAnalysis(circuit, request)),
  dispose: () => undefined,
};

function setup() {
  const store = createLabStore(inline);
  const { doc } = createRcStepDocument();
  const compiled = compile(doc);
  return { store, doc, circuit: compiled.circuit! };
}

describe('lab store: running', () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });

  it('asks for the stop time and step instead of guessing', async () => {
    await ctx.store.getState().run(ctx.circuit, ctx.doc);
    expect(ctx.store.getState().status).toBe('error');
    expect(ctx.store.getState().error).toMatch(/stop time/i);
    expect(ctx.store.getState().playing).toBe(false);
  });

  it('suggests a time scale from the circuit, and says where it came from', () => {
    ctx.store.getState().suggest(ctx.circuit);
    const s = ctx.store.getState();
    expect(s.stop).toMatch(/s$/);
    expect(s.step).toMatch(/s$/);
    expect(s.note).toMatch(/Time constants: C1/);
  });

  it('explains a circuit with no time scale', () => {
    const { doc } = createVoltageDividerDocument();
    ctx.store.getState().suggest(compile(doc).circuit);
    expect(ctx.store.getState().note).toMatch(/no time scale/);
    expect(ctx.store.getState().stop).toBe('');
  });

  it('solves, selects a first curve and starts playing from the beginning', async () => {
    ctx.store.getState().suggest(ctx.circuit);
    await ctx.store.getState().run(ctx.circuit, ctx.doc);
    const s = ctx.store.getState();
    expect(s.status).toBe('ready');
    expect(s.result?.verification.verified).toBe(true);
    expect(s.playing).toBe(true);
    expect(s.time).toBe(0);
    expect(s.probes).toHaveLength(1);
  });

  it('shows why a run failed, with the engine diagnostics', async () => {
    const failing: AnalysisClient = {
      run: () =>
        Promise.resolve({
          kind: 'transient',
          result: {
            status: 'failed',
            engineVersion: 'test',
            diagnostics: [
              {
                code: 'E_NO_DC_PATH',
                severity: 'error',
                message: 'A node has no DC path to ground.',
              },
            ],
          },
        }),
      dispose: () => undefined,
    };
    const store = createLabStore(failing);
    store.getState().setField('stop', '1m');
    store.getState().setField('step', '10u');
    await store.getState().run(ctx.circuit, ctx.doc);
    expect(store.getState().status).toBe('error');
    expect(store.getState().diagnostics[0]?.message).toMatch(/no DC path/);
    expect(store.getState().result).toBeNull();
  });

  it('reports a thrown error from the engine client', async () => {
    const throwing: AnalysisClient = {
      run: () => Promise.reject(new Error('The analysis took too long and was stopped.')),
      dispose: () => undefined,
    };
    const store = createLabStore(throwing);
    store.getState().setField('stop', '1m');
    store.getState().setField('step', '10u');
    await store.getState().run(ctx.circuit, ctx.doc);
    expect(store.getState().error).toMatch(/too long/);
  });

  it('does not solve again for the same drawing, only plays', async () => {
    ctx.store.getState().suggest(ctx.circuit);
    await ctx.store.getState().run(ctx.circuit, ctx.doc);
    const first = ctx.store.getState().result;
    ctx.store.getState().pause();
    await ctx.store.getState().run(ctx.circuit, ctx.doc);
    expect(ctx.store.getState().result).toBe(first);
    expect(ctx.store.getState().playing).toBe(true);
  });

  it('solves again when the drawing is a different one', async () => {
    ctx.store.getState().suggest(ctx.circuit);
    await ctx.store.getState().run(ctx.circuit, ctx.doc);
    const first = ctx.store.getState().result;
    const edited = { ...ctx.doc };
    await ctx.store.getState().run(ctx.circuit, edited);
    expect(ctx.store.getState().result).not.toBe(first);
    expect(ctx.store.getState().resultDoc).toBe(edited);
  });
});

describe('lab store: playback', () => {
  async function playing() {
    const ctx = setup();
    ctx.store.getState().suggest(ctx.circuit);
    await ctx.store.getState().run(ctx.circuit, ctx.doc);
    return ctx;
  }

  it('crosses a run in eight seconds at speed 1, and four at speed 2', async () => {
    const { store } = await playing();
    const stop = store.getState().result!.stopTime;
    store.getState().advance(4);
    expect(store.getState().time).toBeCloseTo(stop / 2, 12);
    store.getState().setSpeed(2);
    store.getState().advance(1);
    expect(store.getState().time).toBeCloseTo(stop * 0.75, 12);
  });

  it('stops at the end, or wraps around when repeating', async () => {
    const { store } = await playing();
    const stop = store.getState().result!.stopTime;
    store.getState().advance(100);
    expect(store.getState().time).toBe(stop);
    expect(store.getState().playing).toBe(false);

    store.getState().play(); // from the end it starts over
    expect(store.getState().time).toBe(0);
    store.getState().setLoop(true);
    store.getState().advance(9);
    expect(store.getState().playing).toBe(true);
    expect(store.getState().time).toBeCloseTo(stop / 8, 12);
  });

  it('pauses and resumes where it was, without solving again', async () => {
    const { store } = await playing();
    store.getState().advance(2);
    const at = store.getState().time;
    store.getState().pause();
    store.getState().advance(2);
    expect(store.getState().time).toBe(at);
    store.getState().play();
    expect(store.getState().time).toBe(at);
    expect(store.getState().playing).toBe(true);
  });

  it('goes back to the start on stop, keeping the result, and drops it on reset', async () => {
    const { store } = await playing();
    store.getState().advance(3);
    store.getState().stopPlayback();
    expect(store.getState().time).toBe(0);
    expect(store.getState().playing).toBe(false);
    expect(store.getState().result).not.toBeNull();
    store.getState().reset();
    expect(store.getState().result).toBeNull();
    expect(store.getState().probes).toEqual([]);
    expect(store.getState().status).toBe('idle');
  });

  it('keeps a scrubbed time inside the run', async () => {
    const { store } = await playing();
    const stop = store.getState().result!.stopTime;
    store.getState().seek(-5);
    expect(store.getState().time).toBe(0);
    store.getState().seek(stop * 10);
    expect(store.getState().time).toBe(stop);
  });

  it('adds and removes curves to plot', async () => {
    const { store } = await playing();
    store.getState().toggleProbe('i:R1');
    expect(store.getState().probes).toContain('i:R1');
    store.getState().toggleProbe('i:R1');
    expect(store.getState().probes).not.toContain('i:R1');
  });

  it('does nothing without a result', () => {
    const store = createLabStore(inline);
    store.getState().play();
    store.getState().advance(1);
    store.getState().seek(1);
    expect(store.getState().playing).toBe(false);
    expect(store.getState().time).toBe(0);
  });
});

describe('lab store: showing a saved run', () => {
  it('loads a result solved earlier, paused at the start, with its settings in the fields', async () => {
    const { store, doc, circuit } = setup();
    store.getState().suggest(circuit);
    await store.getState().run(circuit, doc);
    const solved = store.getState().result!;

    const other = createLabStore(inline);
    other.getState().loadRun(solved, doc, {
      stopTime: solved.stopTime,
      timeStep: solved.timeStep,
      initial: 'zero',
    });
    const s = other.getState();
    expect(s).toMatchObject({
      status: 'ready',
      playing: false,
      time: 0,
      initial: 'zero',
      error: null,
    });
    expect(s.result).toBe(solved);
    expect(s.resultDoc).toBe(doc);
    expect(s.stop).toMatch(/ms$/);
    expect(s.request).toEqual({
      kind: 'transient',
      options: { stopTime: solved.stopTime, timeStep: solved.timeStep, initial: 'zero' },
    });
    expect(s.probes).toHaveLength(1);

    // It can then be played like any other run, without solving.
    other.getState().play();
    other.getState().advance(4);
    expect(other.getState().time).toBeCloseTo(solved.stopTime / 2, 12);
  });

  it('remembers the request that was solved, so that it can be saved', async () => {
    const { store, doc, circuit } = setup();
    store.getState().suggest(circuit);
    await store.getState().run(circuit, doc);
    expect(store.getState().request?.kind).toBe('transient');
    store.getState().reset();
    expect(store.getState().request).toBeNull();
  });
});

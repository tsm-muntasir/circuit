import { compile, createVoltageDividerDocument } from '@eee/circuit-engine';
import { describe, expect, it } from 'vitest';
import { runAnalysis } from '../logic/run';
import { createAnalysisStore, portFromLoad } from './analysisStore';

const { doc } = createVoltageDividerDocument();
const circuit = compile(doc).circuit!;
const direct = {
  run: async (c: typeof circuit, r: Parameters<typeof runAnalysis>[1]) => runAnalysis(c, r),
  dispose: () => undefined,
};

describe('analysis store', () => {
  it('starts on the DC operating point with nothing picked', () => {
    const store = createAnalysisStore(direct);
    expect(store.getState().selectedId).toBe('dc');
    expect(store.getState().picking).toBeNull();
    expect(store.getState().outcome).toBeNull();
  });

  it('choosing a different analysis clears the old inputs and any pick in progress', () => {
    const store = createAnalysisStore(direct);
    store.getState().select('thevenin');
    store.getState().setField('positive', 'n2');
    store.getState().startPicking({ key: 'negative', label: 'b', kind: 'node' });
    store.getState().select('norton');
    expect(store.getState().values).toEqual({});
    expect(store.getState().picking).toBeNull();
  });

  it('fills in the defaults of the chosen analysis, and clears them again on the next choice', () => {
    const store = createAnalysisStore(direct);
    store.getState().select('ac-sweep');
    expect(store.getState().values).toMatchObject({ start: '10', stop: '100k', spacing: 'log' });
    store.getState().select('transient');
    expect(store.getState().values).toEqual({ initial: 'zero' });
  });

  it('asks for a missing input instead of running', async () => {
    const store = createAnalysisStore(direct);
    store.getState().select('thevenin');
    await store.getState().run(circuit, doc);
    expect(store.getState().status).toBe('error');
    expect(store.getState().error).toBe('Choose terminal a.');
    expect(store.getState().outcome).toBeNull();
  });

  it('runs an analysis and remembers which drawing it was for', async () => {
    const store = createAnalysisStore(direct);
    await store.getState().run(circuit, doc);
    expect(store.getState().status).toBe('done');
    expect(store.getState().outcome?.kind).toBe('dc');
    expect(store.getState().outcomeId).toBe('dc');
    expect(store.getState().ranOn).toBe(doc);
  });

  it('reports a failure from the engine client without losing the page', async () => {
    const store = createAnalysisStore({
      run: async () => Promise.reject(new Error('The analysis took too long.')),
      dispose: () => undefined,
    });
    await store.getState().run(circuit, doc);
    expect(store.getState().status).toBe('error');
    expect(store.getState().error).toBe('The analysis took too long.');
  });

  it('shows the running state while waiting', async () => {
    let release: () => void = () => undefined;
    const slow = {
      run: (c: typeof circuit, r: Parameters<typeof runAnalysis>[1]) =>
        new Promise<ReturnType<typeof runAnalysis>>(
          (resolve) => (release = () => resolve(runAnalysis(c, r))),
        ),
      dispose: () => undefined,
    };
    const store = createAnalysisStore(slow);
    const running = store.getState().run(circuit, doc);
    expect(store.getState().status).toBe('running');
    release();
    await running;
    expect(store.getState().status).toBe('done');
  });

  it('clearing removes the result and the highlight', async () => {
    const store = createAnalysisStore(direct);
    await store.getState().run(circuit, doc);
    store.getState().setHighlight(['c1']);
    store.getState().clear();
    expect(store.getState().outcome).toBeNull();
    expect(store.getState().highlight.size).toBe(0);
  });

  it('finds the terminals across a load resistor', () => {
    expect(portFromLoad(circuit, 'R2')).toEqual({ positive: 'n2', negative: '0' });
    expect(portFromLoad(circuit, 'V1')).toBeUndefined();
    expect(portFromLoad(circuit, 'zz')).toBeUndefined();
  });
});

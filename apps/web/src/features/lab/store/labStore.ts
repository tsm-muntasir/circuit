import { formatValue, suggestTransientSettings } from '@eee/circuit-engine';
import type { Circuit, Diagnostic, SchematicDocument, TransientSolved } from '@eee/circuit-engine';
import { create } from 'zustand';
import { findAnalysis } from '../../analysis/logic/catalog';
import type { AnalysisRequest } from '../../analysis/logic/catalog';
import { createAnalysisClient } from '../../analysis/worker/analysisClient';
import type { AnalysisClient } from '../../analysis/worker/analysisClient';
import { PLAYBACK_SECONDS, defaultProbes } from '../logic/playback';

export type LabStatus = 'idle' | 'solving' | 'ready' | 'error';

export const SPEEDS = [0.25, 0.5, 1, 2, 4] as const;

export interface LabState {
  stop: string;
  step: string;
  initial: 'zero' | 'specified' | 'dc';
  /** Why the time scale was chosen, shown beside the fields. */
  note: string | null;

  status: LabStatus;
  result: TransientSolved | null;
  /** The drawing the result belongs to. A different drawing means the result is out of date. */
  resultDoc: SchematicDocument | null;
  /** The request the result was solved for, so the run can be saved. */
  request: AnalysisRequest | null;
  /** Engine diagnostics when the circuit could not be simulated. */
  diagnostics: Diagnostic[];
  error: string | null;

  playing: boolean;
  /** Where the run is now, in simulated seconds. */
  time: number;
  speed: number;
  loop: boolean;
  /** Whether current flow is animated. Turned off, flow is drawn as static arrows. */
  animate: boolean;
  /** Curves on the plots: signal ids from `signalsOf`. */
  probes: string[];

  setField: (key: 'stop' | 'step', value: string) => void;
  setInitial: (value: 'zero' | 'specified' | 'dc') => void;
  suggest: (circuit: Circuit | undefined) => void;
  /** Show a result that was solved earlier (a saved run) as if it had just been solved. It starts paused at 0. */
  loadRun: (
    result: TransientSolved,
    document: SchematicDocument,
    options: { stopTime: number; timeStep: number; initial: 'zero' | 'specified' | 'dc' },
  ) => void;
  /** Solve if there is no up-to-date result, then play from the current time (from the start if it is at the end). */
  run: (circuit: Circuit, document: SchematicDocument) => Promise<void>;
  play: () => void;
  pause: () => void;
  /** Stop and go back to the start, keeping the result. */
  stopPlayback: () => void;
  /** Throw away the result and the probes. */
  reset: () => void;
  seek: (time: number) => void;
  setSpeed: (speed: number) => void;
  setLoop: (loop: boolean) => void;
  setAnimate: (animate: boolean) => void;
  toggleProbe: (id: string) => void;
  /** Move the run forward by `seconds` of real time. Called on each animation frame while playing. */
  advance: (seconds: number) => void;
}

export function createLabStore(client: AnalysisClient = createAnalysisClient()) {
  return create<LabState>()((set, get) => ({
    stop: '',
    step: '',
    initial: 'zero',
    note: null,

    status: 'idle',
    result: null,
    resultDoc: null,
    request: null,
    diagnostics: [],
    error: null,

    playing: false,
    time: 0,
    speed: 1,
    loop: false,
    animate: true,
    probes: [],

    setField: (key, value) =>
      set(key === 'stop' ? { stop: value, note: null } : { step: value, note: null }),
    setInitial: (initial) => set({ initial }),

    suggest: (circuit) => {
      const suggestion = circuit === undefined ? null : suggestTransientSettings(circuit);
      if (suggestion === null) {
        set({
          note: 'This circuit has no capacitor, inductor or AC source, so it has no time scale.',
        });
        return;
      }
      set({
        stop: formatValue(suggestion.stopTime, 's'),
        step: formatValue(suggestion.timeStep, 's'),
        note:
          suggestion.timeConstants.length > 0
            ? `Time constants: ${suggestion.timeConstants
                .map((t) => `${t.elementId} ${formatValue(t.seconds, 's')}`)
                .join(', ')}. The step is a fiftieth of the shortest one.`
            : 'Based on the period of the AC source.',
      });
    },

    run: async (circuit, document) => {
      const { result, resultDoc, status } = get();
      if (status === 'solving') return;
      if (result !== null && resultDoc === document && status === 'ready') {
        get().play();
        return;
      }
      const built = findAnalysis('transient')!.build({
        stop: get().stop,
        step: get().step,
        initial: get().initial,
      });
      if (!built.ok) {
        set({ status: 'error', error: built.error, diagnostics: [], playing: false });
        return;
      }
      set({ status: 'solving', error: null, diagnostics: [], playing: false });
      try {
        const outcome = await client.run(circuit, built.request);
        if (outcome.kind !== 'transient')
          throw new Error('The engine returned the wrong kind of result.');
        if (outcome.result.status !== 'ok') {
          set({
            status: 'error',
            error: 'The circuit could not be simulated.',
            diagnostics: outcome.result.diagnostics,
            result: null,
            resultDoc: null,
          });
          return;
        }
        set({
          status: 'ready',
          result: outcome.result,
          resultDoc: document,
          request: built.request,
          diagnostics: outcome.result.diagnostics,
          error: null,
          time: 0,
          probes: defaultProbes(outcome.result),
        });
        get().play();
      } catch (error) {
        set({
          status: 'error',
          error: error instanceof Error ? error.message : 'The simulation failed.',
        });
      }
    },

    loadRun: (result, document, options) =>
      set({
        status: 'ready',
        result,
        resultDoc: document,
        request: { kind: 'transient', options: { ...options } },
        stop: formatValue(options.stopTime, 's'),
        step: formatValue(options.timeStep, 's'),
        initial: options.initial,
        diagnostics: result.diagnostics,
        error: null,
        note: null,
        playing: false,
        time: 0,
        probes: defaultProbes(result),
      }),

    play: () => {
      const { result, time } = get();
      if (result === null) return;
      const end = result.stopTime;
      set({ playing: true, time: time >= end ? 0 : time });
    },
    pause: () => set({ playing: false }),
    stopPlayback: () => set({ playing: false, time: 0 }),
    reset: () =>
      set({
        status: 'idle',
        result: null,
        resultDoc: null,
        request: null,
        diagnostics: [],
        error: null,
        playing: false,
        time: 0,
        probes: [],
      }),

    seek: (time) => {
      const { result } = get();
      if (result === null) return;
      set({ time: Math.min(Math.max(time, 0), result.stopTime) });
    },
    setSpeed: (speed) => set({ speed }),
    setLoop: (loop) => set({ loop }),
    setAnimate: (animate) => set({ animate }),
    toggleProbe: (id) =>
      set((s) => ({
        probes: s.probes.includes(id) ? s.probes.filter((p) => p !== id) : [...s.probes, id],
      })),

    advance: (seconds) => {
      const { result, playing, time, speed, loop } = get();
      if (result === null || !playing) return;
      const next = time + seconds * speed * (result.stopTime / PLAYBACK_SECONDS);
      if (next < result.stopTime) {
        set({ time: next });
      } else if (loop) {
        set({ time: next % result.stopTime });
      } else {
        set({ time: result.stopTime, playing: false });
      }
    },
  }));
}

export const useLabStore = createLabStore();

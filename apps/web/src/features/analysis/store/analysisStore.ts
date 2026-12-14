import type { Circuit, SchematicDocument } from '@eee/circuit-engine';
import { create } from 'zustand';
import { defaultValues, findAnalysis } from '../logic/catalog';
import type { AnalysisRequest, FieldSpec } from '../logic/catalog';
import type { AnalysisOutcome } from '../logic/run';
import { createAnalysisClient } from '../worker/analysisClient';
import type { AnalysisClient } from '../worker/analysisClient';

export type RunStatus = 'idle' | 'running' | 'done' | 'error';

export interface AnalysisState {
  selectedId: string;
  /** Field values by key: node ids, element ids, or text. */
  values: Record<string, string>;
  /** The field currently waiting for a click on the canvas, if any. */
  picking: FieldSpec | null;
  status: RunStatus;
  outcome: AnalysisOutcome | null;
  /** The analysis that produced `outcome`. */
  outcomeId: string | null;
  /** The request that produced `outcome`, for saving it as a run. */
  request: AnalysisRequest | null;
  /** The document the outcome was computed for. A different document means the result is out of date. */
  ranOn: SchematicDocument | null;
  error: string | null;
  /** Components to highlight on the canvas, for example while the pointer is over a step. */
  highlight: ReadonlySet<string>;
  showAnnotations: boolean;

  select: (id: string) => void;
  setField: (key: string, value: string) => void;
  startPicking: (field: FieldSpec) => void;
  stopPicking: () => void;
  run: (circuit: Circuit, document: SchematicDocument) => Promise<void>;
  clear: () => void;
  setHighlight: (componentIds: readonly string[]) => void;
  toggleAnnotations: () => void;
}

/** Fill in the port from a load resistor's two nodes, when the port is still empty. */
export function portFromLoad(
  circuit: Circuit,
  loadId: string,
): { positive: string; negative: string } | undefined {
  const load = circuit.elements.find((e) => e.id === loadId);
  if (load === undefined || load.type !== 'resistor') return undefined;
  const a = load.nodes['A'];
  const b = load.nodes['B'];
  return a === undefined || b === undefined || a === b ? undefined : { positive: a, negative: b };
}

export function createAnalysisStore(client: AnalysisClient = createAnalysisClient()) {
  return create<AnalysisState>()((set, get) => ({
    selectedId: 'dc',
    values: {},
    picking: null,
    status: 'idle',
    outcome: null,
    outcomeId: null,
    request: null,
    ranOn: null,
    error: null,
    highlight: new Set<string>(),
    showAnnotations: true,

    select: (id) => {
      const spec = findAnalysis(id);
      set({
        selectedId: id,
        values: spec === undefined ? {} : defaultValues(spec),
        picking: null,
        error: null,
      });
    },
    setField: (key, value) => set((s) => ({ values: { ...s.values, [key]: value } })),
    startPicking: (field) => set({ picking: field }),
    stopPicking: () => set({ picking: null }),

    run: async (circuit, document) => {
      const spec = findAnalysis(get().selectedId);
      if (spec === undefined) return;
      const built = spec.build(get().values);
      if (!built.ok) {
        set({ status: 'error', error: built.error });
        return;
      }
      const id = spec.id;
      set({ status: 'running', error: null, picking: null });
      try {
        const outcome = await client.run(circuit, built.request);
        set({ status: 'done', outcome, outcomeId: id, request: built.request, ranOn: document });
      } catch (error) {
        set({
          status: 'error',
          error: error instanceof Error ? error.message : 'The analysis failed.',
        });
      }
    },

    clear: () =>
      set({
        outcome: null,
        outcomeId: null,
        request: null,
        ranOn: null,
        status: 'idle',
        error: null,
        highlight: new Set(),
      }),
    setHighlight: (componentIds) => set({ highlight: new Set(componentIds) }),
    toggleAnnotations: () => set((s) => ({ showAnnotations: !s.showAnnotations })),
  }));
}

export const useAnalysisStore = createAnalysisStore();

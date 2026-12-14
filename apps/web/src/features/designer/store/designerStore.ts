import {
  SAMPLES,
  addComponent,
  applyEdit,
  connectAnchors,
  copySelected,
  createSession,
  currentDocument,
  cutSelected,
  deleteSelected,
  documentBounds,
  flipSelected,
  loadDocument,
  moveSelected,
  pasteClipboardIntoSession,
  redoSession,
  renameDocument,
  rotateSelected,
  select,
  setParam,
  setRef,
  snapPoint,
  undoSession,
  updateSettings,
} from '@eee/circuit-engine';
import type {
  ComponentType,
  EditorSession,
  Point,
  SchematicDocument,
  Selection,
  SettingsPatch,
  WireAnchor,
} from '@eee/circuit-engine';
import { create } from 'zustand';
import { loadStoredDocument, newDocument } from '../services/documentStorage';

export type Tool = 'select' | 'wire' | 'pan';

export interface Viewport {
  /** Screen offset of the document origin, in pixels. */
  x: number;
  y: number;
  zoom: number;
}

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 4;

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/** Zoom by `factor` keeping the document point under `anchor` (screen pixels) where it is. */
export function zoomAround(viewport: Viewport, factor: number, anchor: Point): Viewport {
  const zoom = clampZoom(viewport.zoom * factor);
  const ratio = zoom / viewport.zoom;
  return {
    zoom,
    x: anchor.x - (anchor.x - viewport.x) * ratio,
    y: anchor.y - (anchor.y - viewport.y) * ratio,
  };
}

/** Viewport that shows the whole drawing centred in a view of `size` pixels. */
export function fitViewport(
  doc: SchematicDocument,
  size: { width: number; height: number },
): Viewport {
  // The margin leaves room for the text beside vertical parts and for solved currents (about 90 px wide).
  const bounds = documentBounds(doc, 100);
  if (bounds === undefined || size.width <= 0 || size.height <= 0) {
    return { x: size.width / 2, y: size.height / 2, zoom: 1 };
  }
  const zoom = clampZoom(Math.min(size.width / bounds.width, size.height / bounds.height, 1.5));
  return {
    zoom,
    x: (size.width - bounds.width * zoom) / 2 - bounds.x * zoom,
    y: (size.height - bounds.height * zoom) / 2 - bounds.y * zoom,
  };
}

export interface DesignerState {
  session: EditorSession;
  tool: Tool;
  /** Part armed for placing by the next click on the canvas. */
  placing: ComponentType | null;
  viewport: Viewport;
  /** Size of the canvas on screen, in pixels, kept by the canvas. Used to place parts in the middle of the view. */
  canvasSize: { width: number; height: number };
  showGrid: boolean;

  setTool: (tool: Tool) => void;
  armPlacing: (type: ComponentType | null) => void;
  setViewport: (viewport: Viewport) => void;
  setCanvasSize: (size: { width: number; height: number }) => void;
  toggleGrid: () => void;

  placeComponent: (type: ComponentType, at: Point) => void;
  /**
   * Place a part in the middle of the view without a pointer (NFR-10), one grid step below any part already
   * there, and select it. Returns the new part's reference, or null when it could not be placed.
   */
  placeAtCentre: (type: ComponentType) => string | null;
  completeWire: (from: WireAnchor, to: WireAnchor, waypoints: Point[]) => void;
  setSelection: (selection: Selection) => void;
  selectAll: () => void;
  deleteSelection: () => void;
  rotateSelection: (steps?: number) => void;
  flipSelection: (axis: 'h' | 'v') => void;
  moveSelection: (dx: number, dy: number) => void;
  copySelection: () => void;
  cutSelection: () => void;
  paste: () => void;
  undo: () => void;
  redo: () => void;

  /** Returns an error message to show next to the field, or null when the value was accepted. */
  setParameter: (componentId: string, key: string, raw: unknown) => string | null;
  setReference: (componentId: string, ref: string) => string | null;
  rename: (name: string) => string | null;
  changeSettings: (patch: SettingsPatch) => void;

  newCircuit: () => void;
  openDocument: (doc: SchematicDocument) => void;
  openSample: (key: string) => void;
  clearError: () => void;
}

/**
 * Store factory. All editing logic lives in the engine's pure session functions. This layer
 * only holds state and wires actions to them. Tests build a store with their own document.
 */
export function createDesignerStore(initial: SchematicDocument) {
  return create<DesignerState>()((set, get) => {
    const update = (fn: (session: EditorSession) => EditorSession): void => {
      set((state) => ({ session: fn(state.session) }));
    };
    /** Apply an edit that can fail, and report the failure to the caller. */
    const apply = (
      run: (doc: SchematicDocument) => Parameters<typeof applyEdit>[1],
    ): string | null => {
      let error: string | null = null;
      update((session) => {
        const next = applyEdit(session, run(currentDocument(session)));
        error = next.error;
        return next;
      });
      return error;
    };

    return {
      session: createSession(initial),
      tool: 'select',
      placing: null,
      viewport: { x: 0, y: 0, zoom: 1 },
      canvasSize: { width: 800, height: 600 },
      showGrid: true,

      setTool: (tool) => set({ tool, placing: null }),
      armPlacing: (placing) => set({ placing, tool: 'select' }),
      setViewport: (viewport) => set({ viewport }),
      setCanvasSize: (canvasSize) => set({ canvasSize }),
      toggleGrid: () => set((state) => ({ showGrid: !state.showGrid })),

      placeComponent: (type, at) => {
        update((session) => {
          const edit = addComponent(currentDocument(session), { type, position: at });
          return applyEdit(session, edit, edit.ok ? { componentIds: [edit.id] } : undefined);
        });
      },
      placeAtCentre: (type) => {
        const { viewport, canvasSize } = get();
        const doc = currentDocument(get().session);
        const grid = doc.settings.gridSize;
        let at = snapPoint(
          {
            x: (canvasSize.width / 2 - viewport.x) / viewport.zoom,
            y: (canvasSize.height / 2 - viewport.y) / viewport.zoom,
          },
          grid,
        );
        const taken = (p: Point): boolean =>
          Object.values(doc.components).some((c) => c.position.x === p.x && c.position.y === p.y);
        for (let tries = 0; tries < 50 && taken(at); tries += 1)
          at = { x: at.x, y: at.y + 3 * grid };
        get().placeComponent(type, at);
        set({ placing: null });
        const after = get().session;
        const id = after.selection.componentIds[0];
        return id === undefined || after.error !== null
          ? null
          : (currentDocument(after).components[id]?.ref ?? null);
      },
      completeWire: (from, to, waypoints) => {
        update((session) => {
          const edit = connectAnchors(currentDocument(session), from, to, waypoints);
          return applyEdit(session, edit, edit.ok ? { wireIds: [edit.wireId] } : undefined);
        });
      },
      setSelection: (selection) => update((session) => select(session, selection)),
      selectAll: () =>
        update((session) => {
          const doc = currentDocument(session);
          return select(session, {
            componentIds: Object.keys(doc.components),
            junctionIds: Object.keys(doc.junctions),
            wireIds: Object.keys(doc.wires),
            netLabelIds: Object.keys(doc.netLabels),
          });
        }),
      deleteSelection: () => update(deleteSelected),
      rotateSelection: (steps = 1) => update((session) => rotateSelected(session, steps)),
      flipSelection: (axis) => update((session) => flipSelected(session, axis)),
      moveSelection: (dx, dy) => update((session) => moveSelected(session, dx, dy)),
      copySelection: () => update(copySelected),
      cutSelection: () => update(cutSelected),
      paste: () => update(pasteClipboardIntoSession),
      undo: () => update(undoSession),
      redo: () => update(redoSession),

      setParameter: (componentId, key, raw) => apply((doc) => setParam(doc, componentId, key, raw)),
      setReference: (componentId, ref) => apply((doc) => setRef(doc, componentId, ref)),
      rename: (name) => apply((doc) => renameDocument(doc, name)),
      changeSettings: (patch) => {
        apply((doc) => updateSettings(doc, patch));
      },

      newCircuit: () => {
        update((session) => loadDocument(session, newDocument()));
        set({ viewport: { x: 0, y: 0, zoom: 1 }, tool: 'select', placing: null });
      },
      openDocument: (doc) => {
        update((session) => loadDocument(session, doc));
        set({ tool: 'select', placing: null });
      },
      openSample: (key) => {
        const sample = SAMPLES.find((s) => s.key === key);
        if (sample === undefined) return;
        get().openDocument(sample.create().doc);
      },
      clearError: () => update((session) => ({ ...session, error: null })),
    };
  });
}

/** The designer's shared store. Starts from the autosaved circuit when there is one. */
export const useDesignerStore = createDesignerStore(loadStoredDocument() ?? newDocument());

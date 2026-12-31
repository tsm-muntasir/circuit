import {
  analyzerPanel,
  appendState,
  applyEdit,
  canRedo,
  canUndo,
  commit,
  contentRect,
  createBench,
  createHistory,
  electricalKey,
  findObject,
  fitView,
  holdAnalyzer,
  holdScope,
  initialUi,
  keepScreens,
  pruneSelection,
  redo,
  reduce,
  reset,
  scopePanel,
  seatLabel,
  undo,
  withDamage,
  withGhosts,
  withLogic,
  withMistakes,
  zoomAround,
} from '@eee/lab-core';
import type {
  BenchDocument,
  BenchSolution,
  Edit,
  EditError,
  History,
  AnalyzerDisplay,
  ObjectRef,
  ScopeDisplay,
  ScopeGhost,
  Size,
  UiEvent,
  UiState,
  View,
} from '@eee/lab-core';
import { formatValue } from '@eee/circuit-engine';
import { create } from 'zustand';
import { useLibraryPrefs } from './libraryPrefs';
import { Cancelled, createSolver } from './solverClient';
import type { MessageKey, Params } from '../../../i18n';

/**
 * The state of the bench page. The document and its history are one thing, the interaction state (selection, view,
 * armed part, keyboard cursor) is another, and neither knows about the screen: `reduce` from lab-core decides what an
 * event means, and this store carries out what it asks for.
 */

export interface LogEntry {
  id: number;
  level: 'info' | 'warning';
  key: MessageKey;
  params?: Params;
}

/** What the account's copy of the bench is doing. `none` means this bench is not saved to an account. */
export type AccountStatus =
  'none' | 'saved' | 'pending' | 'saving' | 'conflict' | 'offline' | 'error';

/** Something the bench is saying right now that is not in the log: a wire it did not make, and why. */
export interface BenchNotice {
  key: MessageKey;
  params: Params;
}

export interface BenchSession {
  id: string;
  revision: number;
}

interface BenchState {
  history: History<BenchDocument>;
  ui: UiState;
  /** The size of the canvas in pixels, for fitting and zooming about its middle. */
  canvas: Size;
  log: LogEntry[];
  /** The latest thing the bench refused to do, shown over the bench until the next press or key. */
  notice: BenchNotice | null;
  /** Whether the list of shortcuts is open. */
  helpOpen: boolean;
  session: BenchSession | null;
  accountStatus: AccountStatus;
  /** The revision the server holds, when a save was refused because the bench was saved somewhere else. */
  conflictRevision: number | null;
  /** Whether a change has been made since the bench was loaded or last saved to this browser. */
  localDirty: boolean;
  /** Whether the bench kept in this browser has been offered to the page yet, so that coming back does not reload it. */
  started: boolean;
  /** What the instruments show and what is wrong, from the engine. Redone when something electrical changes. */
  solution: BenchSolution | null;
  /** Whether a newer solution is being worked out, so what is shown may be of the bench a moment ago. */
  solving: boolean;
  /** Where the solution on show was worked out: in the worker, or on the page where there is none or it failed. */
  solvedBy: 'worker' | 'page';

  send: (event: UiEvent) => void;
  setHelp: (open: boolean) => void;
  edit: (edit: Edit, options?: { group?: string; select?: boolean }) => EditError | undefined;
  undo: () => void;
  redo: () => void;
  resetBench: () => void;
  load: (doc: BenchDocument, session?: BenchSession | null) => void;
  setCanvas: (size: Size) => void;
  setView: (view: View) => void;
  zoomBy: (factor: number) => void;
  fit: () => void;
  setSession: (session: BenchSession | null) => void;
  setAccountStatus: (status: AccountStatus, conflictRevision?: number | null) => void;
  markLocalSaved: () => void;
  markStarted: () => void;
  clearLog: () => void;
}

export const ERROR_KEY: Record<EditError, MessageKey> = {
  'unknown-type': 'vlab.error.unknownType',
  'unknown-object': 'vlab.error.unknownObject',
  'too-many-parts': 'vlab.error.tooManyParts',
  'too-many-instruments': 'vlab.error.tooManyInstruments',
  'too-many-boards': 'vlab.error.tooManyBoards',
  'bad-value': 'vlab.error.badValue',
  'bad-reference': 'vlab.error.badReference',
  'duplicate-reference': 'vlab.error.duplicateReference',
  'unknown-model': 'vlab.error.unknownModel',
  'too-many-wires': 'vlab.error.tooManyWires',
  'bad-seat': 'vlab.error.badSeat',
  'hole-occupied': 'vlab.error.holeOccupied',
  'same-hole': 'vlab.error.sameHole',
  'wire-too-long': 'vlab.error.wireTooLong',
  'cannot-seat': 'vlab.error.cannotSeat',
  'not-seatable': 'vlab.error.notSeatable',
  'board-in-use': 'vlab.error.boardInUse',
  submitted: 'vlab.error.submitted',
};

export function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `bench-${Date.now()}`;
}

export const newBench = (name: string): BenchDocument =>
  createBench(newId(), name, new Date().toISOString());

let logCounter = 0;
const entry = (level: LogEntry['level'], key: MessageKey, params?: Params): LogEntry => ({
  id: (logCounter += 1),
  level,
  key,
  ...(params !== undefined && { params }),
});
const MAX_LOG = 100;

const FALLBACK_CANVAS: Size = { w: 1000, h: 600 };

export const useBenchStore = create<BenchState>()((set, get) => {
  const doc = newBench('Untitled bench');
  return {
    history: createHistory(doc),
    ui: initialUi(fitView(contentRect(doc), FALLBACK_CANVAS)),
    canvas: FALLBACK_CANVAS,
    log: [],
    notice: null,
    helpOpen: false,
    session: null,
    accountStatus: 'none',
    conflictRevision: null,
    localDirty: false,
    started: false,
    solution: null,
    solving: false,
    solvedBy: 'page',

    send: (event) => {
      const { ui, history, canvas } = get();
      const step = reduce(ui, event, history.present, canvas);
      const clears = event.type === 'pointerDown' || event.type === 'key';
      set({ ui: step.ui, ...(clears && get().notice !== null && { notice: null }) });
      for (const request of step.requests) {
        switch (request.kind) {
          case 'edit':
            get().edit(request.edit, {
              ...(request.group !== undefined && { group: request.group }),
              select: request.select === 'created',
            });
            break;
          case 'undo':
            get().undo();
            break;
          case 'redo':
            get().redo();
            break;
          case 'fit':
            get().fit();
            break;
          case 'blocked': {
            const params = {
              ref: request.ref,
              plus: request.terminals[0],
              minus: request.terminals[1],
            };
            set({
              notice: { key: 'vlab.notice.supplyShort', params },
              log: [...get().log, entry('warning', 'vlab.notice.supplyShort', params)].slice(
                -MAX_LOG,
              ),
            });
            break;
          }
        }
      }
    },

    setHelp: (helpOpen) => set({ helpOpen }),

    edit: (edit, options = {}) => {
      const { history, ui } = get();
      const result = applyEdit(history.present, edit);
      if (result.error !== undefined) {
        set({ log: [...get().log, entry('warning', ERROR_KEY[result.error])].slice(-MAX_LOG) });
        return result.error;
      }
      const next = commit(history, result.doc, {
        now: Date.now(),
        ...(options.group !== undefined && { group: options.group }),
      });
      const selection =
        options.select === true && result.created.length > 0
          ? result.created
          : pruneSelection(result.doc, ui.selection);
      if (edit.type === 'add') useLibraryPrefs.getState().used(edit.objectType);
      const logged = logFor(edit, result.created, result.doc);
      const extra: LogEntry[] = [
        ...(result.notices ?? []).map((n) =>
          entry('warning', 'vlab.log.notSeated', { ref: n.ref }),
        ),
        ...seatingChanges(history.present, result.doc),
      ];
      set({
        history: next,
        ui: { ...ui, selection },
        localDirty: true,
        ...(get().accountStatus !== 'none' &&
          get().accountStatus !== 'conflict' && { accountStatus: 'pending' as const }),
        ...((logged !== null || extra.length > 0) && {
          log: [...get().log, ...(logged === null ? [] : [logged]), ...extra].slice(-MAX_LOG),
        }),
      });
      return undefined;
    },

    undo: () => {
      const { history, ui } = get();
      if (!canUndo(history)) return;
      const next = undo(history);
      set({
        history: next,
        ui: { ...ui, selection: pruneSelection(next.present, ui.selection) },
        localDirty: true,
        log: [...get().log, entry('info', 'vlab.log.undone')].slice(-MAX_LOG),
        ...(get().accountStatus === 'saved' && { accountStatus: 'pending' as const }),
      });
    },

    redo: () => {
      const { history, ui } = get();
      if (!canRedo(history)) return;
      const next = redo(history);
      set({
        history: next,
        ui: { ...ui, selection: pruneSelection(next.present, ui.selection) },
        localDirty: true,
        log: [...get().log, entry('info', 'vlab.log.redone')].slice(-MAX_LOG),
        ...(get().accountStatus === 'saved' && { accountStatus: 'pending' as const }),
      });
    },

    // Reset keeps the bench's name and settings, and is itself one undo step.
    resetBench: () => {
      const { history, ui } = get();
      const result = applyEdit(history.present, {
        type: 'reset',
        id: newId(),
        now: new Date().toISOString(),
      });
      set({
        history: commit(history, result.doc, { now: Date.now() }),
        ui: { ...ui, selection: [], armed: null, mode: { kind: 'idle' } },
        localDirty: true,
        log: [...get().log, entry('info', 'vlab.log.reset')].slice(-MAX_LOG),
        ...(get().accountStatus === 'saved' && { accountStatus: 'pending' as const }),
      });
    },

    load: (doc, session = null) => {
      const { ui } = get();
      set({
        history: reset(doc),
        ui: {
          ...ui,
          selection: [],
          armed: null,
          mode: { kind: 'idle' },
          view: fitView(contentRect(doc), get().canvas),
        },
        session,
        accountStatus: session === null ? 'none' : 'saved',
        conflictRevision: null,
        localDirty: false,
        log: [...get().log, entry('info', 'vlab.log.loaded', { name: doc.meta.name })].slice(
          -MAX_LOG,
        ),
      });
    },

    setCanvas: (size) => {
      const previous = get().canvas;
      if (previous.w === size.w && previous.h === size.h) return;
      set({ canvas: size });
    },

    setView: (view) => set({ ui: { ...get().ui, view } }),

    zoomBy: (factor) => {
      const { ui, canvas } = get();
      set({
        ui: { ...ui, view: zoomAround(ui.view, factor, { x: canvas.w / 2, y: canvas.h / 2 }) },
      });
    },

    fit: () => {
      const { ui, canvas } = get();
      set({ ui: { ...ui, view: fitView(contentRect(get().history.present), canvas) } });
    },

    setSession: (session) => set({ session }),
    setAccountStatus: (accountStatus, conflictRevision = null) =>
      set({ accountStatus, conflictRevision }),
    markLocalSaved: () => set({ localDirty: false }),
    markStarted: () => set({ started: true }),
    clearLog: () => set({ log: [] }),
  };
});

function logFor(edit: Edit, created: readonly ObjectRef[], doc: BenchDocument): LogEntry | null {
  switch (edit.type) {
    case 'add':
    case 'addBoard': {
      const made = created[0];
      const object = made === undefined ? undefined : findObject(doc, made);
      return object === undefined
        ? null
        : entry('info', 'vlab.log.added', { name: 'ref' in object ? object.ref : object.id });
    }
    case 'addWire': {
      const made = created[0];
      const wire = made === undefined ? undefined : doc.wires.find((w) => w.id === made.id);
      return wire === undefined
        ? null
        : entry('info', 'vlab.log.wired', {
            from: seatLabel(doc, wire.a),
            to: seatLabel(doc, wire.b),
          });
    }
    case 'record':
      return entry('info', 'vlab.log.recorded', {
        text: edit.observation.text,
        instrument: edit.observation.instrument,
      });
    case 'duplicate':
      return entry('info', 'vlab.log.duplicated', { count: created.length });
    case 'delete':
      return entry('info', 'vlab.log.deleted', { count: edit.targets.length });
    default:
      return null;
  }
}

export const currentDoc = (s: { history: History<BenchDocument> }): BenchDocument =>
  s.history.present;

/** A line in the log for each part that went into holes or came out of them. */
function seatingChanges(before: BenchDocument, after: BenchDocument): LogEntry[] {
  const out: LogEntry[] = [];
  for (const part of after.parts) {
    const was = before.parts.find((p) => p.id === part.id)?.seating;
    const now = part.seating;
    if (
      now !== undefined &&
      (was === undefined ||
        was.boardId !== now.boardId ||
        JSON.stringify(was.holes) !== JSON.stringify(now.holes))
    ) {
      const first = Object.values(now.holes)[0];
      out.push(
        entry('info', 'vlab.log.seated', {
          ref: part.ref,
          hole:
            first === undefined
              ? ''
              : seatLabel(after, { kind: 'hole', boardId: now.boardId, hole: first }),
        }),
      );
    } else if (
      now === undefined &&
      was !== undefined &&
      before.parts.some((p) => p.id === part.id)
    ) {
      out.push(entry('info', 'vlab.log.unseated', { ref: part.ref }));
    }
  }
  return out;
}

/**
 * Keeps the solution of the bench up to date. It is redone only when something electrical changed (a seating, a
 * value, a setting, a fuse), not when things only moved, and a bench that was solved before (undo, redo) is not solved
 * again. In a browser the solving is done by a worker, and the latest request wins: the answer to an older one is
 * thrown away. Where there is no worker the answer comes at once.
 *
 * What opened or tripped while the bench settled is written into the bench as it stands, without a step of its own in
 * the history: undoing the edit that caused it takes the damage back with it, and redoing the edit causes it again,
 * the same way.
 */
export const solver = createSolver();
const solutions = new Map<string, BenchSolution>();
const SOLUTIONS_KEPT = 40;
let solvedKey: string | null = null;
let generation = 0;

function remember(key: string, solution: BenchSolution): void {
  solutions.delete(key);
  solutions.set(key, solution);
  if (solutions.size > SOLUTIONS_KEPT) solutions.delete(solutions.keys().next().value!);
}

/** The last screen each scope showed from a trigger, which stopping, normal and single triggering hold on to. */
const heldScreens = new Map<string, ScopeDisplay>();
/** The earlier screens each scope keeps drawn when its persistence is on. The keys are the bench's id and the instrument's. */
const scopeFrames = new Map<string, ScopeGhost[]>();
/** The states each logic analyzer in state mode has seen, and the display each one holds while it is stopped. */
const analyzerStates = new Map<string, string[]>();
const heldAnalyzers = new Map<string, AnalyzerDisplay>();

/** Forgets the states an analyzer has seen, and shows it as it is now. */
export function clearAnalyzerStates(id: string): void {
  const state = useBenchStore.getState();
  const key = `${state.history.present.id}/${id}`;
  analyzerStates.delete(key);
  heldAnalyzers.delete(key);
  const live = state.solution?.displays[id];
  if (state.solution === null || state.solution === undefined || live?.kind !== 'analyzer') return;
  useBenchStore.setState({
    solution: {
      ...state.solution,
      displays: { ...state.solution.displays, [id]: { ...live, history: [] } },
    },
  });
}

/**
 * The solution with the screen of each scope as its controls say it is to be: held when it is stopped, or when it is
 * waiting for a trigger, with the earlier screens that persistence keeps. `stop` lists the scopes that took their one
 * screen in single mode and are to be stopped. A logic analyzer in state mode is given the states it has seen.
 */
function withScreens(
  doc: BenchDocument,
  solution: BenchSolution,
): { solution: BenchSolution; stop: string[] } {
  let shown = solution;
  const stop: string[] = [];
  const show = (id: string, display: BenchSolution['displays'][string]): void => {
    shown = { ...shown, displays: { ...shown.displays, [id]: display } };
  };
  for (const instrument of doc.instruments) {
    if (instrument.type === 'scope') {
      const live = solution.displays[instrument.id];
      if (live === undefined || live.kind !== 'scope') continue;
      const panel = scopePanel(instrument);
      const result = holdScope(panel, live, heldScreens.get(instrument.id));
      if (result.held === undefined) heldScreens.delete(instrument.id);
      else heldScreens.set(instrument.id, result.held);
      const key = `${doc.id}/${instrument.id}`;
      const frames = keepScreens(scopeFrames.get(key) ?? [], result.shown, panel.persistence);
      if (frames.length === 0) scopeFrames.delete(key);
      else scopeFrames.set(key, frames);
      const withTrail = withGhosts(result.shown, frames);
      if (withTrail !== live) show(instrument.id, withTrail);
      if (result.stop) stop.push(instrument.id);
    } else if (instrument.type === 'la') {
      const live = solution.displays[instrument.id];
      if (live === undefined || live.kind !== 'analyzer') continue;
      const panel = analyzerPanel(instrument);
      const key = `${doc.id}/${instrument.id}`;
      const seen = analyzerStates.get(key) ?? [];
      const next =
        panel.run && panel.mode === 'state' && live.state === 'ok'
          ? appendState(seen, live.word)
          : seen;
      analyzerStates.set(key, next);
      const current = panel.mode === 'state' ? { ...live, history: next } : live;
      const result = holdAnalyzer(panel, current, heldAnalyzers.get(key));
      if (result.held === undefined) heldAnalyzers.delete(key);
      else heldAnalyzers.set(key, result.held);
      if (result.shown !== live) show(instrument.id, result.shown);
    }
  }
  return { solution: shown, stop };
}

/** Takes a solution for the bench with this key, if the bench is still the one it was made for. */
function adopt(key: string, solution: BenchSolution, by?: 'worker' | 'page'): void {
  const state = useBenchStore.getState();
  const doc = state.history.present;
  if (electricalKey(doc) !== key) return;
  remember(key, solution);
  const screens = withScreens(doc, solution);
  const stopScopes = (): void => {
    for (const id of screens.stop)
      useBenchStore
        .getState()
        .edit(
          { type: 'setParam', target: { kind: 'instrument', id }, key: 'run', value: false },
          { group: `panel:${id}:run` },
        );
  };
  // In assessment mode the mistakes the bench shows are noted in it as it is solved, once each.
  // What flip-flops and counters remember is written into them in the same way, so that it is saved and solved from.
  const damaged = withMistakes(
    withLogic(
      withDamage(doc, solution.damage, solution.trips, solution.partDamage),
      solution.logic,
    ),
    solution.findings,
  );
  if (damaged === doc) {
    solvedKey = key;
    useBenchStore.setState({
      solution: screens.solution,
      solving: false,
      ...(by !== undefined && { solvedBy: by }),
    });
    stopScopes();
    return;
  }
  const kept = { ...screens.solution, damage: [], trips: [], partDamage: [] };
  solvedKey = electricalKey(damaged);
  remember(solvedKey, kept);
  const instruments = new Map(doc.instruments.map((i) => [i.id, i.ref]));
  useBenchStore.setState({
    history: { ...state.history, present: damaged },
    solution: kept,
    solving: false,
    ...(by !== undefined && { solvedBy: by }),
    localDirty: true,
    log: [
      ...state.log,
      ...solution.trips.map((t) =>
        entry('warning', 'vlab.log.tripped', {
          ref: instruments.get(t.instrumentId) ?? t.instrumentId,
          limit: t.current,
        }),
      ),
      ...solution.partDamage.map((d) =>
        entry('warning', 'vlab.log.partFailed', {
          ref: d.ref,
          value: formatValue(d.value, d.quantity === 'power' ? 'W' : 'A', { digits: 3 }),
          rating: formatValue(d.rating, d.quantity === 'power' ? 'W' : 'A', { digits: 3 }),
        }),
      ),
      ...solution.damage.map((d) =>
        entry('warning', 'vlab.log.fuseBlown', {
          ref: instruments.get(d.instrumentId) ?? d.instrumentId,
          jack: d.fuse === 'fuseMa' ? 'mA' : '10A',
          current: d.current.toFixed(3),
          rating: d.rating,
        }),
      ),
    ].slice(-MAX_LOG),
    ...(state.accountStatus !== 'none' &&
      state.accountStatus !== 'conflict' && { accountStatus: 'pending' as const }),
  });
  stopScopes();
}

useBenchStore.subscribe((state, previous) => {
  // Most updates are the pointer moving: the bench itself is the same object, and there is nothing to do.
  if (state.history.present === previous.history.present && state.solution !== null) return;
  const doc = state.history.present;
  const key = electricalKey(doc);
  if (key === solvedKey && state.solution !== null) return;
  solvedKey = key;
  const known = solutions.get(key);
  if (known !== undefined) {
    adopt(key, known);
    return;
  }
  if (!solver.async) {
    adopt(key, solver.solveNow(doc), 'page');
    return;
  }
  generation += 1;
  const mine = generation;
  useBenchStore.setState({ solving: true });
  solver
    .request(doc)
    .then((solution) => {
      if (mine === generation) adopt(key, solution, solver.lastBy);
    })
    .catch((error: unknown) => {
      // An overtaken request is not a failure. Anything else is solved here, so the bench is never left without numbers.
      if (error instanceof Cancelled || mine !== generation) return;
      adopt(key, solver.solveNow(doc), 'page');
    });
});
adopt(
  electricalKey(useBenchStore.getState().history.present),
  solver.solveNow(useBenchStore.getState().history.present),
);

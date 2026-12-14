export * from './types.ts';
export {
  TERMINAL_LAYOUT,
  distance,
  distancePointToSegment,
  endpointPosition,
  segmentIndexAt,
  segmentsProperlyCross,
  snapPoint,
  snapToGrid,
  terminalPosition,
  transformLocal,
  wirePolyline,
} from './geometry.ts';
export {
  addComponent,
  addJunction,
  addNetLabel,
  addWire,
  connectAnchors,
  connectEndpointToWire,
  deleteItems,
  extractClipboard,
  flipComponents,
  moveItems,
  nextRef,
  pasteClipboard,
  renameDocument,
  positionOf,
  rotateComponents,
  setParam,
  setPort,
  setRef,
  splitWireAtPoint,
  updateSettings,
} from './commands.ts';
export type {
  AddComponentOptions,
  Clipboard,
  Edit,
  Selection,
  SettingsPatch,
  WireAnchor,
} from './commands.ts';
export {
  DEFAULT_HISTORY_LIMIT,
  canRedo,
  canUndo,
  commit,
  createHistory,
  redo,
  undo,
} from './history.ts';
export type { History } from './history.ts';
export {
  componentBounds,
  documentBounds,
  hitTest,
  itemsInRect,
  nearestPointOnWire,
} from './hit.ts';
export type { Hit, HitOptions, Rect } from './hit.ts';
export { routeOrthogonal } from './routing.ts';
export { deriveWireFlows, wireCurrent } from './wireFlow.ts';
export type { FlowTerm, WireFlows } from './wireFlow.ts';
export {
  EMPTY_SELECTION,
  applyEdit,
  copySelected,
  createSession,
  currentDocument,
  cutSelected,
  deleteSelected,
  flipSelected,
  isSelectionEmpty,
  loadDocument,
  moveSelected,
  pasteClipboardIntoSession,
  redoSession,
  rotateSelected,
  sanitiseSelection,
  select,
  toggleSelected,
  undoSession,
} from './session.ts';
export type { EditorSession, SelectionSet } from './session.ts';
export {
  SAMPLES,
  createRcStepDocument,
  createSeriesParallelDocument,
  createSeriesRlcDocument,
  createVoltageDividerDocument,
} from './samples.ts';
export type { SampleDocument } from './samples.ts';

import type { ComponentType, ParamValue } from '../model/elements.ts';

/**
 * The editor's document: what the user drew (docs/03-circuit-engine.md section 3.1).
 * Collections are keyed by id so edits are O(1) and history snapshots share structure.
 * Geometry never decides connectivity. Only wires, junctions, net labels and ground symbols do.
 */

export const CURRENT_SCHEMA_VERSION = 1;

export interface Point {
  x: number;
  y: number;
}

export type Rotation = 0 | 90 | 180 | 270;

export type Endpoint =
  | { kind: 'terminal'; componentId: string; terminal: string }
  | { kind: 'junction'; junctionId: string };

export interface SchematicComponent {
  id: string;
  type: ComponentType;
  /** Reference designator such as "R1". Unique within the document. */
  ref: string;
  /** Component origin in document units, on the grid. */
  position: Point;
  /** Clockwise rotation on screen, in degrees. */
  rotation: Rotation;
  /** Mirroring, applied before rotation. */
  flip: { h: boolean; v: boolean };
  /** Parameter values in SI units. Text such as "4.7k" is accepted from imported files. */
  params: Record<string, ParamValue>;
}

export interface Junction {
  id: string;
  position: Point;
}

export interface Wire {
  id: string;
  from: Endpoint;
  to: Endpoint;
  /** Bend points between the two endpoints, in order. */
  waypoints: Point[];
}

export interface NetLabel {
  id: string;
  name: string;
  position: Point;
  attachedTo: Endpoint;
}

export interface AnalysisPort {
  id: string;
  name: string;
  positive: Endpoint;
  negative: Endpoint;
}

export interface TextAnnotation {
  id: string;
  position: Point;
  text: string;
}

export type SymbolStandard = 'ANSI' | 'IEC';

export interface SchematicDocument {
  schemaVersion: number;
  id: string;
  meta: { name: string; createdAt: string; modifiedAt: string };
  settings: {
    gridSize: number;
    symbolStandard: SymbolStandard;
    showLabels: boolean;
    showValues: boolean;
  };
  components: Record<string, SchematicComponent>;
  junctions: Record<string, Junction>;
  wires: Record<string, Wire>;
  netLabels: Record<string, NetLabel>;
  ports: Record<string, AnalysisPort>;
  annotations: Record<string, TextAnnotation>;
}

export const DEFAULT_GRID_SIZE = 20;

export function createEmptyDocument(
  id: string,
  name: string,
  now: string = new Date().toISOString(),
): SchematicDocument {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    id,
    meta: { name, createdAt: now, modifiedAt: now },
    settings: {
      gridSize: DEFAULT_GRID_SIZE,
      symbolStandard: 'ANSI',
      showLabels: true,
      showValues: true,
    },
    components: {},
    junctions: {},
    wires: {},
    netLabels: {},
    ports: {},
    annotations: {},
  };
}

/** Stable string key for an endpoint, for maps and sets. */
export function endpointKey(endpoint: Endpoint): string {
  return endpoint.kind === 'terminal'
    ? `t:${endpoint.componentId}\u0001${endpoint.terminal}`
    : `j:${endpoint.junctionId}`;
}

export function sameEndpoint(a: Endpoint, b: Endpoint): boolean {
  return endpointKey(a) === endpointKey(b);
}

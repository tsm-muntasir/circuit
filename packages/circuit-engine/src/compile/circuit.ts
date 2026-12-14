import type { ElementType } from '../model/elements.ts';

/**
 * The engine's input: a netlist (docs/03-circuit-engine.md section 3.2).
 * Produced by `compile()`; solvers consume nothing else.
 */

export type NodeId = string;
export type ElementId = string;

/** The reference node. All ground symbols are this node. */
export const GROUND_NODE: NodeId = '0';

export type ElementParamValue = number | boolean | string;

export interface Element {
  /** The reference designator, for example "R1". */
  id: ElementId;
  type: ElementType;
  /** Terminal name to node. For example `{ A: "n1", B: "0" }`. */
  nodes: Record<string, NodeId>;
  params: Record<string, ElementParamValue>;
  /** For CCVS and CCCS: the element whose current controls this one (terminal 1 to terminal 2). */
  control?: { kind: 'current'; elementId: ElementId };
}

export interface CircuitPort {
  id: string;
  name: string;
  positive: NodeId;
  negative: NodeId;
}

export interface Circuit {
  /** Source document id. */
  id: string;
  ground: NodeId;
  /** "0" first, then "n1", "n2", ... in a stable order. */
  nodes: NodeId[];
  /** Ordered by reference designator (R2 before R10). */
  elements: Element[];
  ports: CircuitPort[];
  /** Element id to the schematic component id, so results can be drawn on the schematic. */
  sourceMap: Record<ElementId, string>;
  /** Node to the net label names attached to it, when any. */
  nodeLabels: Record<NodeId, string[]>;
}

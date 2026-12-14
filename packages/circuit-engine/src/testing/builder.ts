import {
  addComponent,
  addJunction,
  addNetLabel,
  addWire,
  connectEndpointToWire,
} from '../schematic/commands.ts';
import type { Edit } from '../schematic/commands.ts';
import { createVoltageDividerDocument } from '../schematic/samples.ts';
import { createEmptyDocument } from '../schematic/types.ts';
import type { Endpoint, Point, SchematicDocument } from '../schematic/types.ts';
import type { ComponentType, ParamValue } from '../model/elements.ts';

/** Test helper: build documents with the real commands and fail loudly on any rejected edit. */
export class DocBuilder {
  doc: SchematicDocument = createEmptyDocument('doc', 'test', '2026-01-01T00:00:00.000Z');

  private apply<T extends object>(edit: Edit<T>): T & { ok: true } {
    if (!edit.ok) throw new Error(edit.error);
    this.doc = edit.doc;
    return edit;
  }

  add(
    type: ComponentType,
    x: number,
    y: number,
    params: Record<string, ParamValue> = {},
    options: { rotation?: 0 | 90 | 180 | 270; ref?: string } = {},
  ): string {
    const result = this.apply(
      addComponent(this.doc, {
        type,
        position: { x, y },
        params,
        ...(options.rotation !== undefined && { rotation: options.rotation }),
        ...(options.ref !== undefined && { ref: options.ref }),
      }),
    );
    return result.id;
  }

  t(componentId: string, terminal: string): Endpoint {
    return { kind: 'terminal', componentId, terminal };
  }

  j(junctionId: string): Endpoint {
    return { kind: 'junction', junctionId };
  }

  junction(x: number, y: number): string {
    return this.apply(addJunction(this.doc, { x, y })).id;
  }

  wire(from: Endpoint, to: Endpoint, waypoints: Point[] = []): string {
    return this.apply(addWire(this.doc, from, to, waypoints)).id;
  }

  connectToWire(from: Endpoint, wireId: string, x: number, y: number): string {
    return this.apply(connectEndpointToWire(this.doc, from, wireId, { x, y })).junctionId;
  }

  label(name: string, at: Endpoint, x = 0, y = 0): string {
    return this.apply(addNetLabel(this.doc, name, { x, y }, at)).id;
  }
}

/** Recursively freeze, so any command that mutates its input throws in strict mode. */
export function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/** The voltage divider from the golden corpus (case 1), wrapped so tests can keep editing it. */
export function voltageDivider(): { b: DocBuilder; ids: Record<string, string> } {
  const { doc, ids } = createVoltageDividerDocument();
  const b = new DocBuilder();
  b.doc = doc;
  return { b, ids };
}

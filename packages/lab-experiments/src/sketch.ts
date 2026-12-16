import { addComponent, addJunction, addWire, createEmptyDocument } from '@eee/circuit-engine';
import type {
  ComponentType,
  Endpoint,
  ParamValue,
  Point,
  SchematicDocument,
} from '@eee/circuit-engine';

/**
 * Draws the circuit of an experiment with the commands of the schematic editor, so that it is valid by construction.
 * The diagram is the reference: the ideal circuit that expected values are solved from is this drawing, compiled.
 */
export class Sketch {
  doc: SchematicDocument;
  private readonly ids: Record<string, string> = {};

  constructor(id: string, name: string) {
    this.doc = createEmptyDocument(id, name, '2026-12-16T00:00:00.000Z');
  }

  private ok<T extends object>(
    result: ({ ok: true; doc: SchematicDocument } & T) | { ok: false; error: string },
  ): T {
    if (!result.ok) throw new Error(`The diagram is invalid: ${result.error}`);
    this.doc = result.doc;
    return result;
  }

  part(
    key: string,
    type: ComponentType,
    at: Point,
    params: Record<string, ParamValue> = {},
    rotation: 0 | 90 | 180 | 270 = 0,
  ): void {
    const id = this.ok(addComponent(this.doc, { type, position: at, params, rotation })).id;
    this.ids[key] = id;
    // The reference of a part is given in the order that parts are drawn, and the experiment names parts by it. A part
    // drawn out of order would be called something else than its key says.
    const made = this.doc.components[id];
    if (type !== 'ground' && made?.ref !== key.toUpperCase())
      throw new Error(`The part drawn as ${key} is called ${made?.ref}: draw them in order.`);
  }

  t(key: string, terminal: string): Endpoint {
    return { kind: 'terminal', componentId: this.ids[key]!, terminal };
  }

  junction(key: string, at: Point): Endpoint {
    const id = this.ok(addJunction(this.doc, at)).id;
    this.ids[key] = id;
    return { kind: 'junction', junctionId: id };
  }

  wire(from: Endpoint, to: Endpoint, waypoints: Point[] = []): void {
    this.ok(addWire(this.doc, from, to, waypoints));
  }
}

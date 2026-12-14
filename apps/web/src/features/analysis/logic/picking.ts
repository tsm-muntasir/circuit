import type { Hit, SchematicDocument } from '@eee/circuit-engine';
import type { FieldSpec } from './catalog';

/** What `compile()` knows about which node each terminal and junction belongs to. */
export interface NodeLookup {
  terminalNodes: Readonly<Record<string, string>>;
  junctionNodes: Readonly<Record<string, string>>;
}

/**
 * The node under a click: a terminal, a junction, or a wire (through the end it starts from).
 * `undefined` when the click is on something that is not part of a net.
 */
export function nodeAtHit(
  doc: SchematicDocument,
  lookup: NodeLookup,
  hit: Hit | undefined,
): string | undefined {
  if (hit === undefined) return undefined;
  if (hit.kind === 'terminal' && hit.endpoint.kind === 'terminal') {
    return lookup.terminalNodes[`${hit.endpoint.componentId}.${hit.endpoint.terminal}`];
  }
  if (hit.kind === 'junction') return lookup.junctionNodes[hit.id];
  if (hit.kind === 'wire') {
    const wire = doc.wires[hit.id];
    if (wire === undefined) return undefined;
    const end = wire.from;
    return end.kind === 'terminal'
      ? lookup.terminalNodes[`${end.componentId}.${end.terminal}`]
      : lookup.junctionNodes[end.junctionId];
  }
  return undefined;
}

/** The element (its reference designator) under a click, if it is a part and its type is allowed. */
export function elementAtHit(
  doc: SchematicDocument,
  hit: Hit | undefined,
  allowed: readonly string[] | undefined,
): string | undefined {
  if (hit === undefined) return undefined;
  const componentId =
    hit.kind === 'component'
      ? hit.id
      : hit.kind === 'terminal' && hit.endpoint.kind === 'terminal'
        ? hit.endpoint.componentId
        : undefined;
  const component = componentId === undefined ? undefined : doc.components[componentId];
  if (component === undefined) return undefined;
  if (allowed !== undefined && !allowed.includes(component.type)) return undefined;
  return component.ref;
}

/** The value a click gives to the field being picked, or `undefined` if the click means nothing for it. */
export function pickValue(
  doc: SchematicDocument,
  lookup: NodeLookup,
  field: FieldSpec,
  hit: Hit | undefined,
): string | undefined {
  if (field.kind === 'node') return nodeAtHit(doc, lookup, hit);
  if (field.kind === 'element') return elementAtHit(doc, hit, field.elementTypes);
  return undefined;
}

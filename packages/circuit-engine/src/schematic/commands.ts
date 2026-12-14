import { COMPONENT_DEFS, isComponentType } from '../model/elements.ts';
import type { ComponentType, ParamValue } from '../model/elements.ts';
import { validateParam } from '../model/params.ts';
import {
  distance,
  endpointPosition,
  segmentIndexAt,
  snapPoint,
  snapToGrid,
  wirePolyline,
} from './geometry.ts';
import { endpointKey, sameEndpoint } from './types.ts';
import type {
  AnalysisPort,
  Endpoint,
  Junction,
  Point,
  Rotation,
  SchematicComponent,
  SchematicDocument,
  Wire,
} from './types.ts';

/**
 * Document edits. Every command is a pure function: it returns a new document that shares
 * unchanged parts with the old one, and never mutates its input. That makes undo/redo a
 * stack of documents (see history.ts) and keeps React re-renders cheap.
 */

export type Edit<T extends object = object> =
  ({ ok: true; doc: SchematicDocument } & T) | { ok: false; error: string };

function fail(error: string): { ok: false; error: string } {
  return { ok: false, error };
}

/** Smallest `${prefix}${n}` (n >= 1) not already used as a key. Deterministic, so tests are stable. */
function freshId(prefix: string, used: Record<string, unknown>): string {
  for (let n = 1; ; n += 1) {
    const candidate = `${prefix}${n}`;
    if (!(candidate in used)) return candidate;
  }
}

/** Lowest unused reference designator for a component type, for example "R3". */
export function nextRef(doc: SchematicDocument, type: ComponentType): string {
  const prefix = COMPONENT_DEFS[type].refPrefix;
  const used = new Set(Object.values(doc.components).map((c) => c.ref));
  for (let n = 1; ; n += 1) {
    if (!used.has(`${prefix}${n}`)) return `${prefix}${n}`;
  }
}

function defaultParams(type: ComponentType): Record<string, ParamValue> {
  const params: Record<string, ParamValue> = {};
  for (const def of COMPONENT_DEFS[type].params) params[def.key] = def.default;
  return params;
}

function endpointExists(doc: SchematicDocument, endpoint: Endpoint): boolean {
  if (endpoint.kind === 'junction') return endpoint.junctionId in doc.junctions;
  const component = doc.components[endpoint.componentId];
  return (
    component !== undefined && COMPONENT_DEFS[component.type].terminals.includes(endpoint.terminal)
  );
}

// ---------------------------------------------------------------------------------------
// Components
// ---------------------------------------------------------------------------------------

export interface AddComponentOptions {
  type: ComponentType;
  position: Point;
  rotation?: Rotation;
  flip?: { h: boolean; v: boolean };
  /** Override automatic id and reference (used by paste and tests). */
  id?: string;
  ref?: string;
  params?: Record<string, ParamValue>;
}

export function addComponent(
  doc: SchematicDocument,
  options: AddComponentOptions,
): Edit<{ id: string }> {
  if (!isComponentType(options.type)) return fail(`Unknown component type "${options.type}"`);
  const id = options.id ?? freshId('c', doc.components);
  if (id in doc.components) return fail(`A component with id "${id}" already exists`);

  const ref = options.ref ?? nextRef(doc, options.type);
  if (Object.values(doc.components).some((c) => c.ref === ref)) {
    return fail(`Reference "${ref}" is already used`);
  }

  const component: SchematicComponent = {
    id,
    type: options.type,
    ref,
    position: snapPoint(options.position, doc.settings.gridSize),
    rotation: options.rotation ?? 0,
    flip: options.flip ?? { h: false, v: false },
    params: { ...defaultParams(options.type), ...options.params },
  };
  return { ok: true, id, doc: { ...doc, components: { ...doc.components, [id]: component } } };
}

function updateComponents(
  doc: SchematicDocument,
  ids: readonly string[],
  update: (component: SchematicComponent) => SchematicComponent,
): Edit {
  const components = { ...doc.components };
  for (const id of ids) {
    const existing = components[id];
    if (existing === undefined) return fail(`Component "${id}" does not exist`);
    components[id] = update(existing);
  }
  return { ok: true, doc: { ...doc, components } };
}

/** Rotate each component in place by `steps` quarter turns clockwise (negative turns anticlockwise). */
export function rotateComponents(doc: SchematicDocument, ids: readonly string[], steps = 1): Edit {
  const quarterTurns = ((Math.round(steps) % 4) + 4) % 4;
  return updateComponents(doc, ids, (c) => ({
    ...c,
    rotation: ((c.rotation + quarterTurns * 90) % 360) as Rotation,
  }));
}

export function flipComponents(
  doc: SchematicDocument,
  ids: readonly string[],
  axis: 'h' | 'v',
): Edit {
  return updateComponents(doc, ids, (c) => ({ ...c, flip: { ...c.flip, [axis]: !c.flip[axis] } }));
}

/** Set one parameter. The value is validated and normalised ("4.7k" is stored as 4700). */
export function setParam(
  doc: SchematicDocument,
  componentId: string,
  key: string,
  raw: unknown,
): Edit {
  const component = doc.components[componentId];
  if (component === undefined) return fail(`Component "${componentId}" does not exist`);
  const def = COMPONENT_DEFS[component.type].params.find((p) => p.key === key);
  if (def === undefined)
    return fail(`${COMPONENT_DEFS[component.type].label} has no parameter "${key}"`);
  const result = validateParam(def, raw);
  if (!result.ok) return fail(result.error);
  return updateComponents(doc, [componentId], (c) => ({
    ...c,
    params: { ...c.params, [key]: result.value },
  }));
}

/** Rename a component. If other components name it as their controller, they follow. */
export function setRef(doc: SchematicDocument, componentId: string, newRef: string): Edit {
  const component = doc.components[componentId];
  if (component === undefined) return fail(`Component "${componentId}" does not exist`);
  const ref = newRef.trim();
  if (ref === '') return fail('Reference must not be empty');
  if (/\s/.test(ref)) return fail('Reference must not contain spaces');
  if (Object.values(doc.components).some((c) => c.id !== componentId && c.ref === ref)) {
    return fail(`Reference "${ref}" is already used`);
  }
  const components: Record<string, SchematicComponent> = {};
  for (const [id, c] of Object.entries(doc.components)) {
    if (id === componentId) components[id] = { ...c, ref };
    else if (c.params['controller'] === component.ref) {
      components[id] = { ...c, params: { ...c.params, controller: ref } };
    } else components[id] = c;
  }
  return { ok: true, doc: { ...doc, components } };
}

// ---------------------------------------------------------------------------------------
// Junctions, wires, labels, ports
// ---------------------------------------------------------------------------------------

export function addJunction(doc: SchematicDocument, position: Point): Edit<{ id: string }> {
  const id = freshId('j', doc.junctions);
  const junction: Junction = { id, position: snapPoint(position, doc.settings.gridSize) };
  return { ok: true, id, doc: { ...doc, junctions: { ...doc.junctions, [id]: junction } } };
}

export function addWire(
  doc: SchematicDocument,
  from: Endpoint,
  to: Endpoint,
  waypoints: readonly Point[] = [],
): Edit<{ id: string }> {
  if (!endpointExists(doc, from)) return fail('The wire start is not a valid terminal or junction');
  if (!endpointExists(doc, to)) return fail('The wire end is not a valid terminal or junction');
  if (sameEndpoint(from, to)) return fail('A wire cannot start and end at the same point');
  const duplicate = Object.values(doc.wires).some(
    (w) =>
      (sameEndpoint(w.from, from) && sameEndpoint(w.to, to)) ||
      (sameEndpoint(w.from, to) && sameEndpoint(w.to, from)),
  );
  if (duplicate) return fail('These two points are already connected by a wire');

  const id = freshId('w', doc.wires);
  const wire: Wire = {
    id,
    from,
    to,
    waypoints: waypoints.map((p) => snapPoint(p, doc.settings.gridSize)),
  };
  return { ok: true, id, doc: { ...doc, wires: { ...doc.wires, [id]: wire } } };
}

/**
 * Split a wire at `position`, which must lie on the wire, by inserting a junction.
 * The two halves keep the original endpoints, so connectivity is unchanged. This is the
 * only way a wire can be connected to the middle of another wire.
 */
export function splitWireAtPoint(
  doc: SchematicDocument,
  wireId: string,
  position: Point,
): Edit<{ junctionId: string; wireIds: [string, string] }> {
  const wire = doc.wires[wireId];
  if (wire === undefined) return fail(`Wire "${wireId}" does not exist`);
  const polyline = wirePolyline(doc, wire);
  if (polyline === undefined) return fail(`Wire "${wireId}" has a missing endpoint`);

  const at = snapPoint(position, doc.settings.gridSize);
  const segment = segmentIndexAt(polyline, at);
  if (segment === -1) return fail('The point is not on the wire');
  if (distance(at, polyline[0]!) === 0 || distance(at, polyline[polyline.length - 1]!) === 0) {
    return fail('The point is at the end of the wire. Connect to the terminal instead');
  }

  // Waypoints before the split point stay with the first half, the rest go to the second.
  // Segment i runs from polyline[i] to polyline[i+1]; waypoint k is polyline[k+1].
  const firstWaypoints = wire.waypoints.slice(0, segment).filter((p) => distance(p, at) > 0);
  const secondWaypoints = wire.waypoints.slice(segment).filter((p) => distance(p, at) > 0);

  const junctionResult = addJunction(doc, at);
  if (!junctionResult.ok) return junctionResult;
  const junctionId = junctionResult.id;
  const junctionEndpoint: Endpoint = { kind: 'junction', junctionId };

  const firstId = wireId;
  const secondId = freshId('w', { ...doc.wires });
  const wires = { ...doc.wires };
  wires[firstId] = {
    id: firstId,
    from: wire.from,
    to: junctionEndpoint,
    waypoints: firstWaypoints,
  };
  wires[secondId] = {
    id: secondId,
    from: junctionEndpoint,
    to: wire.to,
    waypoints: secondWaypoints,
  };

  return {
    ok: true,
    junctionId,
    wireIds: [firstId, secondId],
    doc: { ...junctionResult.doc, wires },
  };
}

/**
 * Connect an endpoint to the middle of an existing wire: splits the wire with a junction at
 * `position` and adds a wire from `from` to that junction. The editor calls this when the
 * user drops a wire end on another wire.
 */
export function connectEndpointToWire(
  doc: SchematicDocument,
  from: Endpoint,
  wireId: string,
  position: Point,
  waypoints: readonly Point[] = [],
): Edit<{ junctionId: string; wireId: string }> {
  if (!endpointExists(doc, from)) return fail('The wire start is not a valid terminal or junction');
  const split = splitWireAtPoint(doc, wireId, position);
  if (!split.ok) return split;
  const added = addWire(
    split.doc,
    from,
    { kind: 'junction', junctionId: split.junctionId },
    waypoints,
  );
  if (!added.ok) return added;
  return { ok: true, junctionId: split.junctionId, wireId: added.id, doc: added.doc };
}

/**
 * One end of a wire being drawn: an existing terminal or junction, or a point on an existing
 * wire. A point on a wire becomes a junction only when the wire is finished, so cancelling a
 * half-drawn wire never leaves a stray junction behind.
 */
export type WireAnchor = { endpoint: Endpoint } | { wireId: string; at: Point };

/**
 * Finish a wire between two anchors in one edit (one undo step). Any anchor that sits on an
 * existing wire splits that wire with a junction, which is how a wire ends up connected to
 * the middle of another one.
 */
export function connectAnchors(
  doc: SchematicDocument,
  from: WireAnchor,
  to: WireAnchor,
  waypoints: readonly Point[] = [],
): Edit<{ wireId: string }> {
  if ('endpoint' in from && 'endpoint' in to) {
    const added = addWire(doc, from.endpoint, to.endpoint, waypoints);
    return added.ok ? { ok: true, doc: added.doc, wireId: added.id } : added;
  }
  const reversed = [...waypoints].reverse();
  if ('endpoint' in from && 'wireId' in to) {
    const connected = connectEndpointToWire(doc, from.endpoint, to.wireId, to.at, waypoints);
    return connected.ok ? { ok: true, doc: connected.doc, wireId: connected.wireId } : connected;
  }
  if ('wireId' in from && 'endpoint' in to) {
    const connected = connectEndpointToWire(doc, to.endpoint, from.wireId, from.at, reversed);
    return connected.ok ? { ok: true, doc: connected.doc, wireId: connected.wireId } : connected;
  }
  if ('wireId' in from && 'wireId' in to) {
    // Both ends on one wire would join two points of the same net: redundant, so refuse.
    if (from.wireId === to.wireId) {
      return fail('Both ends are on the same wire, so the new wire would add nothing');
    }
    const split = splitWireAtPoint(doc, to.wireId, to.at);
    if (!split.ok) return split;
    const connected = connectEndpointToWire(
      split.doc,
      { kind: 'junction', junctionId: split.junctionId },
      from.wireId,
      from.at,
      reversed,
    );
    return connected.ok ? { ok: true, doc: connected.doc, wireId: connected.wireId } : connected;
  }
  return fail('Invalid wire ends');
}

export function addNetLabel(
  doc: SchematicDocument,
  name: string,
  position: Point,
  attachedTo: Endpoint,
): Edit<{ id: string }> {
  const trimmed = name.trim();
  if (trimmed === '') return fail('A net label needs a name');
  if (!endpointExists(doc, attachedTo)) return fail('The label is not attached to a valid point');
  const id = freshId('n', doc.netLabels);
  const label = {
    id,
    name: trimmed,
    position: snapPoint(position, doc.settings.gridSize),
    attachedTo,
  };
  return { ok: true, id, doc: { ...doc, netLabels: { ...doc.netLabels, [id]: label } } };
}

export function setPort(
  doc: SchematicDocument,
  name: string,
  positive: Endpoint,
  negative: Endpoint,
  id?: string,
): Edit<{ id: string }> {
  if (!endpointExists(doc, positive) || !endpointExists(doc, negative)) {
    return fail('Both port points must be valid terminals or junctions');
  }
  if (sameEndpoint(positive, negative)) return fail('The two port points must be different');
  const portId = id ?? freshId('p', doc.ports);
  const port: AnalysisPort = { id: portId, name: name.trim() || portId, positive, negative };
  return { ok: true, id: portId, doc: { ...doc, ports: { ...doc.ports, [portId]: port } } };
}

// ---------------------------------------------------------------------------------------
// Moving and deleting
// ---------------------------------------------------------------------------------------

export interface Selection {
  componentIds?: readonly string[];
  junctionIds?: readonly string[];
  wireIds?: readonly string[];
  netLabelIds?: readonly string[];
}

function translate(point: Point, dx: number, dy: number): Point {
  return { x: point.x + dx, y: point.y + dy };
}

/**
 * Move components and junctions by (dx, dy), snapped to the grid. Wires follow because they
 * reference their endpoints by id. A wire's bend points move too when both its ends move,
 * so a wire inside the selection keeps its shape.
 */
export function moveItems(
  doc: SchematicDocument,
  selection: Selection,
  dx: number,
  dy: number,
): Edit {
  const grid = doc.settings.gridSize;
  const sdx = snapToGrid(dx, grid);
  const sdy = snapToGrid(dy, grid);
  const componentIds = new Set(selection.componentIds ?? []);
  const junctionIds = new Set(selection.junctionIds ?? []);
  for (const id of componentIds)
    if (!(id in doc.components)) return fail(`Component "${id}" does not exist`);
  for (const id of junctionIds)
    if (!(id in doc.junctions)) return fail(`Junction "${id}" does not exist`);

  const moves = (endpoint: Endpoint): boolean =>
    endpoint.kind === 'terminal'
      ? componentIds.has(endpoint.componentId)
      : junctionIds.has(endpoint.junctionId);

  const components = { ...doc.components };
  for (const id of componentIds) {
    const c = components[id]!;
    components[id] = { ...c, position: translate(c.position, sdx, sdy) };
  }
  const junctions = { ...doc.junctions };
  for (const id of junctionIds) {
    const j = junctions[id]!;
    junctions[id] = { ...j, position: translate(j.position, sdx, sdy) };
  }
  const wires: Record<string, Wire> = {};
  for (const [id, wire] of Object.entries(doc.wires)) {
    wires[id] =
      moves(wire.from) && moves(wire.to)
        ? { ...wire, waypoints: wire.waypoints.map((p) => translate(p, sdx, sdy)) }
        : wire;
  }
  const netLabels: typeof doc.netLabels = {};
  for (const [id, label] of Object.entries(doc.netLabels)) {
    netLabels[id] = moves(label.attachedTo)
      ? { ...label, position: translate(label.position, sdx, sdy) }
      : label;
  }
  return { ok: true, doc: { ...doc, components, junctions, wires, netLabels } };
}

function endpointInSets(
  endpoint: Endpoint,
  components: Set<string>,
  junctions: Set<string>,
): boolean {
  return endpoint.kind === 'terminal'
    ? components.has(endpoint.componentId)
    : junctions.has(endpoint.junctionId);
}

/**
 * Delete the selection and everything that depends on it: wires attached to deleted
 * components or junctions, labels attached to them, and ports that use them. Junctions
 * left with no wires are removed too, because a bare junction means nothing.
 */
export function deleteItems(doc: SchematicDocument, selection: Selection): SchematicDocument {
  const components = new Set(selection.componentIds ?? []);
  const junctions = new Set(selection.junctionIds ?? []);
  const wireIds = new Set(selection.wireIds ?? []);
  const labelIds = new Set(selection.netLabelIds ?? []);

  const keptWires: Record<string, Wire> = {};
  for (const [id, wire] of Object.entries(doc.wires)) {
    const dead =
      wireIds.has(id) ||
      endpointInSets(wire.from, components, junctions) ||
      endpointInSets(wire.to, components, junctions);
    if (!dead) keptWires[id] = wire;
  }

  const usedJunctions = new Set<string>();
  for (const wire of Object.values(keptWires)) {
    for (const end of [wire.from, wire.to]) {
      if (end.kind === 'junction') usedJunctions.add(end.junctionId);
    }
  }
  const keptJunctions: Record<string, Junction> = {};
  for (const [id, junction] of Object.entries(doc.junctions)) {
    // Keep a junction only if a surviving wire uses it. Junctions that never had a wire
    // and were not selected are kept as well, so a user can place one before wiring.
    const hadWires = Object.values(doc.wires).some(
      (w) => endpointKey(w.from) === `j:${id}` || endpointKey(w.to) === `j:${id}`,
    );
    if (junctions.has(id)) continue;
    if (usedJunctions.has(id) || !hadWires) keptJunctions[id] = junction;
  }

  const keptLabels: typeof doc.netLabels = {};
  for (const [id, label] of Object.entries(doc.netLabels)) {
    const dead =
      labelIds.has(id) ||
      endpointInSets(label.attachedTo, components, junctions) ||
      (label.attachedTo.kind === 'junction' && !(label.attachedTo.junctionId in keptJunctions));
    if (!dead) keptLabels[id] = label;
  }

  const keptPorts: typeof doc.ports = {};
  for (const [id, port] of Object.entries(doc.ports)) {
    const dead =
      endpointInSets(port.positive, components, junctions) ||
      endpointInSets(port.negative, components, junctions) ||
      (port.positive.kind === 'junction' && !(port.positive.junctionId in keptJunctions)) ||
      (port.negative.kind === 'junction' && !(port.negative.junctionId in keptJunctions));
    if (!dead) keptPorts[id] = port;
  }

  const keptComponents: Record<string, SchematicComponent> = {};
  for (const [id, component] of Object.entries(doc.components)) {
    if (!components.has(id)) keptComponents[id] = component;
  }

  return {
    ...doc,
    components: keptComponents,
    junctions: keptJunctions,
    wires: keptWires,
    netLabels: keptLabels,
    ports: keptPorts,
  };
}

/** Position of a terminal or junction, for callers that hold an endpoint. */
export function positionOf(doc: SchematicDocument, endpoint: Endpoint): Point | undefined {
  return endpointPosition(doc, endpoint);
}

// ---------------------------------------------------------------------------------------
// Copy and paste
// ---------------------------------------------------------------------------------------

export interface Clipboard {
  components: SchematicComponent[];
  junctions: Junction[];
  wires: Wire[];
}

/**
 * Copy a selection. A wire is included only when both its ends are inside the selection
 * (on selected components or selected junctions), so pasting never creates a wire that
 * leads back to the original circuit.
 */
export function extractClipboard(doc: SchematicDocument, selection: Selection): Clipboard {
  const componentIds = new Set(selection.componentIds ?? []);
  const junctionIds = new Set(selection.junctionIds ?? []);
  const inside = (e: Endpoint): boolean => endpointInSets(e, componentIds, junctionIds);
  return {
    components: [...componentIds].flatMap((id) => (doc.components[id] ? [doc.components[id]] : [])),
    junctions: [...junctionIds].flatMap((id) => (doc.junctions[id] ? [doc.junctions[id]] : [])),
    wires: Object.values(doc.wires).filter((w) => inside(w.from) && inside(w.to)),
  };
}

/**
 * Paste a clipboard at an offset. New ids and new reference designators are assigned, and
 * a controlling-element name is remapped when its controller was copied as well.
 */
export function pasteClipboard(
  doc: SchematicDocument,
  clipboard: Clipboard,
  dx: number,
  dy: number,
): Edit<{ componentIds: string[]; junctionIds: string[]; wireIds: string[] }> {
  const grid = doc.settings.gridSize;
  const sdx = snapToGrid(dx, grid);
  const sdy = snapToGrid(dy, grid);

  let next = doc;
  const componentMap = new Map<string, string>();
  const refMap = new Map<string, string>();
  for (const source of clipboard.components) {
    const added = addComponent(next, {
      type: source.type,
      position: translate(source.position, sdx, sdy),
      rotation: source.rotation,
      flip: { ...source.flip },
      params: { ...source.params },
    });
    if (!added.ok) return added;
    next = added.doc;
    componentMap.set(source.id, added.id);
    refMap.set(source.ref, next.components[added.id]!.ref);
  }
  // Remap controller names to the pasted copies where the controller was also copied.
  const remapped = { ...next.components };
  for (const newId of componentMap.values()) {
    const component = remapped[newId]!;
    const controllerRef = component.params['controller'];
    if (typeof controllerRef === 'string' && refMap.has(controllerRef)) {
      remapped[newId] = {
        ...component,
        params: { ...component.params, controller: refMap.get(controllerRef)! },
      };
    }
  }
  next = { ...next, components: remapped };

  const junctionMap = new Map<string, string>();
  for (const source of clipboard.junctions) {
    const added = addJunction(next, translate(source.position, sdx, sdy));
    if (!added.ok) return added;
    next = added.doc;
    junctionMap.set(source.id, added.id);
  }

  const mapEndpoint = (e: Endpoint): Endpoint =>
    e.kind === 'terminal'
      ? { kind: 'terminal', componentId: componentMap.get(e.componentId)!, terminal: e.terminal }
      : { kind: 'junction', junctionId: junctionMap.get(e.junctionId)! };

  const wireIds: string[] = [];
  for (const source of clipboard.wires) {
    const added = addWire(
      next,
      mapEndpoint(source.from),
      mapEndpoint(source.to),
      source.waypoints.map((p) => translate(p, sdx, sdy)),
    );
    if (!added.ok) return added;
    next = added.doc;
    wireIds.push(added.id);
  }

  return {
    ok: true,
    doc: next,
    componentIds: [...componentMap.values()],
    junctionIds: [...junctionMap.values()],
    wireIds,
  };
}

// ---------------------------------------------------------------------------------------
// Document-level settings
// ---------------------------------------------------------------------------------------

export function renameDocument(doc: SchematicDocument, name: string): Edit {
  const trimmed = name.trim();
  if (trimmed === '') return fail('The circuit needs a name');
  if (trimmed.length > 120) return fail('The name must be 120 characters or fewer');
  return { ok: true, doc: { ...doc, meta: { ...doc.meta, name: trimmed } } };
}

export interface SettingsPatch {
  showLabels?: boolean;
  showValues?: boolean;
  symbolStandard?: SchematicDocument['settings']['symbolStandard'];
}

/** Change display settings. The grid size is fixed: terminals must sit on grid points. */
export function updateSettings(doc: SchematicDocument, patch: SettingsPatch): Edit {
  if (patch.symbolStandard !== undefined && !['ANSI', 'IEC'].includes(patch.symbolStandard)) {
    return fail('Symbol standard must be ANSI or IEC');
  }
  return { ok: true, doc: { ...doc, settings: { ...doc.settings, ...patch } } };
}

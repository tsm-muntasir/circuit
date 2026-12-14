import { createDiagnostic } from '../diagnostics/diagnostics.ts';
import type { Diagnostic, DiagnosticCode } from '../diagnostics/diagnostics.ts';
import {
  COMPONENT_DEFS,
  CONTROLLER_TYPES,
  TWO_TERMINAL_TYPES,
  VOLTAGE_SOURCE_TYPES,
  isComponentType,
  isElementType,
} from '../model/elements.ts';
import type { ComponentType } from '../model/elements.ts';
import { validateParam } from '../model/params.ts';
import {
  distance,
  endpointPosition,
  segmentIndexAt,
  segmentsProperlyCross,
  wirePolyline,
} from '../schematic/geometry.ts';
import { endpointKey } from '../schematic/types.ts';
import type { Endpoint, Point, SchematicComponent, SchematicDocument } from '../schematic/types.ts';
import { GROUND_NODE } from './circuit.ts';
import type { Circuit, CircuitPort, Element, ElementParamValue, NodeId } from './circuit.ts';
import { DisjointSets } from './dsu.ts';
import { createWireIndex } from './wireIndex.ts';
import { naturalCompare } from './naturalCompare.ts';

export interface CompileOptions {
  /** Also report wires that cross without a junction (`I_CROSSING_NOT_CONNECTED`). Off by default. */
  reportCrossings?: boolean;
}

export interface CompileResult {
  /** Present only when compilation produced no errors. Warnings do not block it. */
  circuit?: Circuit;
  diagnostics: Diagnostic[];
  /** `"<componentId>.<terminal>"` to node, for annotating the schematic. */
  terminalNodes: Record<string, NodeId>;
  /** Junction id to node, so a click on a junction or wire can be resolved to a node. */
  junctionNodes: Record<string, NodeId>;
}

interface Terminal {
  key: string;
  componentId: string;
  ref: string;
  type: ComponentType;
  terminal: string;
  /** Terminals of an `open` marker are intentional breaks, not connections. */
  marker: boolean;
}

const EPSILON = 1e-6;

function compareTerminals(a: Terminal, b: Terminal): number {
  return (
    naturalCompare(a.ref, b.ref) ||
    naturalCompare(a.componentId, b.componentId) ||
    naturalCompare(a.terminal, b.terminal)
  );
}

/**
 * Turn what the user drew into a netlist the solvers can use, and report problems on the way.
 *
 * Connectivity comes only from four things: wires, junctions, net labels with the same name,
 * and ground symbols. Where wires happen to cross or parts happen to touch on the canvas
 * makes no difference, and such near-misses are reported as warnings instead.
 *
 * The function is pure and deterministic: the same document gives the same netlist, whatever
 * order its keys were created in.
 */
export function compile(doc: SchematicDocument, options: CompileOptions = {}): CompileResult {
  const diagnostics: Diagnostic[] = [];
  const report = (
    code: DiagnosticCode,
    message: string,
    details: Parameters<typeof createDiagnostic>[2] = {},
  ): void => {
    diagnostics.push(createDiagnostic(code, message, details));
  };

  const grid = doc.settings.gridSize;

  // --- 1. Components and terminals -------------------------------------------------------
  const components: SchematicComponent[] = [];
  for (const component of Object.values(doc.components)) {
    if (!isComponentType(component.type)) {
      report(
        'E_INVALID_DOCUMENT',
        `Component ${component.id} has unknown type "${component.type}".`,
        {
          componentIds: [component.id],
        },
      );
      continue;
    }
    components.push(component);
  }
  components.sort((a, b) => naturalCompare(a.ref, b.ref) || naturalCompare(a.id, b.id));

  const sets = new DisjointSets();
  const terminals = new Map<string, Terminal>();
  const refOwners = new Map<string, string[]>();

  for (const component of components) {
    const def = COMPONENT_DEFS[component.type];
    const marker = component.type === 'open';
    for (const name of def.terminals) {
      const key = endpointKey({ kind: 'terminal', componentId: component.id, terminal: name });
      terminals.set(key, {
        key,
        componentId: component.id,
        ref: component.ref,
        type: component.type,
        terminal: name,
        marker,
      });
      sets.add(key);
    }
    if (component.type !== 'ground' && component.type !== 'open') {
      refOwners.set(component.ref, [...(refOwners.get(component.ref) ?? []), component.id]);
    }
  }
  for (const [ref, owners] of refOwners) {
    if (owners.length > 1) {
      report('E_DUPLICATE_REF', `Reference ${ref} is used by ${owners.length} components.`, {
        componentIds: owners,
        suggestion: 'Rename one of them so every reference is unique.',
      });
    }
  }

  const junctionIds = Object.keys(doc.junctions).sort(naturalCompare);
  for (const id of junctionIds) sets.add(endpointKey({ kind: 'junction', junctionId: id }));

  /** Key of a valid endpoint, or undefined when it points at something that does not exist. */
  const resolve = (endpoint: Endpoint): string | undefined => {
    const key = endpointKey(endpoint);
    return sets.has(key) ? key : undefined;
  };

  // --- 2. Wires ---------------------------------------------------------------------------
  const attached = new Set<string>(); // terminal keys that have a wire or label on them
  interface ValidWire {
    id: string;
    key: string;
    polyline: Point[];
  }
  const validWires: ValidWire[] = [];
  for (const id of Object.keys(doc.wires).sort(naturalCompare)) {
    const wire = doc.wires[id]!;
    const from = resolve(wire.from);
    const to = resolve(wire.to);
    const polyline = wirePolyline(doc, wire);
    if (from === undefined || to === undefined || polyline === undefined) {
      report('E_INVALID_DOCUMENT', `Wire ${id} is attached to something that does not exist.`, {
        wireIds: [id],
      });
      continue;
    }
    sets.union(from, to);
    attached.add(from);
    attached.add(to);
    validWires.push({ id, key: from, polyline });
  }

  // --- 3. Net labels: equal names are one net ---------------------------------------------
  const labelAnchor = new Map<string, string>();
  const labelEntries: { name: string; key: string }[] = [];
  for (const id of Object.keys(doc.netLabels).sort(naturalCompare)) {
    const label = doc.netLabels[id]!;
    const key = resolve(label.attachedTo);
    if (key === undefined || label.name.trim() === '') {
      report(
        'E_INVALID_DOCUMENT',
        `Net label ${id} is not attached to a valid point or has no name.`,
      );
      continue;
    }
    const name = label.name.trim();
    attached.add(key);
    labelEntries.push({ name, key });
    const anchor = labelAnchor.get(name);
    if (anchor === undefined) labelAnchor.set(name, key);
    else sets.union(anchor, key);
  }

  // --- 4. Ground symbols are one node -----------------------------------------------------
  const groundTerminals = [...terminals.values()].filter((t) => t.type === 'ground');
  for (let i = 1; i < groundTerminals.length; i += 1) {
    sets.union(groundTerminals[0]!.key, groundTerminals[i]!.key);
  }

  // --- 5. Nets and node numbering ---------------------------------------------------------
  interface Net {
    root: string;
    terminals: Terminal[]; // real terminals only
    markers: number;
    wires: number;
    labels: number;
  }
  const nets = new Map<string, Net>();
  const netOf = (root: string): Net => {
    let net = nets.get(root);
    if (net === undefined) {
      net = { root, terminals: [], markers: 0, wires: 0, labels: 0 };
      nets.set(root, net);
    }
    return net;
  };
  for (const terminal of terminals.values()) {
    const net = netOf(sets.find(terminal.key));
    if (terminal.marker) net.markers += 1;
    else net.terminals.push(terminal);
  }
  for (const wire of validWires) netOf(sets.find(wire.key)).wires += 1;
  for (const entry of labelEntries) netOf(sets.find(entry.key)).labels += 1;
  for (const net of nets.values()) net.terminals.sort(compareTerminals);

  const hasGround = groundTerminals.length > 0;
  if (!hasGround) {
    report('E_NO_GROUND', 'The circuit has no ground symbol, so there is no reference node.', {
      suggestion: 'Place a ground symbol and connect it to the circuit.',
    });
  }
  const groundRoot = hasGround ? sets.find(groundTerminals[0]!.key) : undefined;

  const numbered = [...nets.values()]
    .filter((net) => net.terminals.length > 0 && net.root !== groundRoot)
    .sort((a, b) => compareTerminals(a.terminals[0]!, b.terminals[0]!));
  const nodeOfRoot = new Map<string, NodeId>();
  if (groundRoot !== undefined) nodeOfRoot.set(groundRoot, GROUND_NODE);
  numbered.forEach((net, index) => nodeOfRoot.set(net.root, `n${index + 1}`));

  const terminalNodes: Record<string, NodeId> = {};
  for (const terminal of terminals.values()) {
    if (terminal.marker) continue;
    const node = nodeOfRoot.get(sets.find(terminal.key));
    if (node !== undefined) terminalNodes[`${terminal.componentId}.${terminal.terminal}`] = node;
  }
  const junctionNodes: Record<string, NodeId> = {};
  for (const id of junctionIds) {
    const node = nodeOfRoot.get(sets.find(endpointKey({ kind: 'junction', junctionId: id })));
    if (node !== undefined) junctionNodes[id] = node;
  }
  const terminalNode = (componentId: string, name: string): NodeId =>
    terminalNodes[`${componentId}.${name}`]!;

  // --- 6. Elements ------------------------------------------------------------------------
  const byRef = new Map<string, SchematicComponent>();
  for (const component of components) {
    if (component.type !== 'ground' && component.type !== 'open' && !byRef.has(component.ref)) {
      byRef.set(component.ref, component);
    }
  }

  const elements: Element[] = [];
  const sourceMap: Record<string, string> = {};
  for (const component of components) {
    if (!isElementType(component.type)) continue;
    const def = COMPONENT_DEFS[component.type];
    const label = component.ref;
    const mark = { elementIds: [label], componentIds: [component.id] };

    const nodes: Record<string, NodeId> = {};
    for (const name of def.terminals) nodes[name] = terminalNode(component.id, name);

    const params: Record<string, ElementParamValue> = {};
    let control: Element['control'];
    for (const paramDef of def.params) {
      const raw = component.params[paramDef.key];

      if (paramDef.key === 'controller') {
        const target = typeof raw === 'string' ? byRef.get(raw.trim()) : undefined;
        if (typeof raw !== 'string' || raw.trim() === '') {
          report('E_UNKNOWN_CONTROLLER', `${label} has no controlling element.`, {
            ...mark,
            suggestion: 'Choose the element whose current controls this source.',
          });
        } else if (target === undefined) {
          report(
            'E_UNKNOWN_CONTROLLER',
            `${label}: controlling element "${raw}" does not exist.`,
            mark,
          );
        } else if (target.id === component.id) {
          report('E_UNKNOWN_CONTROLLER', `${label} cannot be controlled by itself.`, mark);
        } else if (!CONTROLLER_TYPES.has(target.type)) {
          report(
            'E_UNKNOWN_CONTROLLER',
            `${label}: the current in ${target.ref} cannot be used as a control.`,
            mark,
          );
        } else {
          control = { kind: 'current', elementId: target.ref };
        }
        continue;
      }

      if (raw === undefined) {
        if (!paramDef.optional)
          report('E_INVALID_VALUE', `${label}: ${paramDef.label} is missing.`, mark);
        continue;
      }
      const result = validateParam(paramDef, raw);
      if (!result.ok) report('E_INVALID_VALUE', `${label}: ${result.error}.`, mark);
      else params[paramDef.key] = result.value;
    }

    // A source across a single node is a contradiction. Other parts across one node do nothing.
    const [first, second] = def.terminals as readonly [string, string, ...string[]];
    if (nodes[first] === nodes[second]) {
      if (VOLTAGE_SOURCE_TYPES.has(component.type)) {
        report('E_SHORTED_SOURCE', `${label} has both terminals on the same node.`, {
          ...mark,
          suggestion: 'Connect the two terminals to different points.',
        });
      } else if (TWO_TERMINAL_TYPES.has(component.type)) {
        report(
          'W_SHORTED_ELEMENT',
          `${label} has both terminals on the same node, so it has no effect.`,
          mark,
        );
      }
    }

    const element: Element = { id: label, type: component.type, nodes, params };
    if (control !== undefined) element.control = control;
    elements.push(element);
    sourceMap[label] = component.id;
  }

  // --- 7. Ports ---------------------------------------------------------------------------
  const nodeOfEndpoint = (endpoint: Endpoint): NodeId | undefined => {
    const key = resolve(endpoint);
    return key === undefined ? undefined : nodeOfRoot.get(sets.find(key));
  };
  const ports: CircuitPort[] = [];
  for (const id of Object.keys(doc.ports).sort(naturalCompare)) {
    const port = doc.ports[id]!;
    const positive = nodeOfEndpoint(port.positive);
    const negative = nodeOfEndpoint(port.negative);
    if (positive === undefined || negative === undefined) {
      report('E_INVALID_DOCUMENT', `Port ${port.name} is not attached to a connected point.`);
      continue;
    }
    ports.push({ id, name: port.name, positive, negative });
  }

  // --- 8. Warnings about how the drawing is connected ------------------------------------
  interface Spot {
    key: string;
    root: string;
    position: Point;
    terminal?: Terminal;
    junctionId?: string;
    order: number;
  }
  const spots: Spot[] = [];
  const realTerminals = [...terminals.values()].filter((t) => !t.marker).sort(compareTerminals);
  for (const terminal of realTerminals) {
    const endpoint: Endpoint = {
      kind: 'terminal',
      componentId: terminal.componentId,
      terminal: terminal.terminal,
    };
    const position = endpointPosition(doc, endpoint);
    if (position === undefined) continue;
    spots.push({
      key: terminal.key,
      root: sets.find(terminal.key),
      position,
      terminal,
      order: spots.length,
    });
  }
  for (const id of junctionIds) {
    const key = endpointKey({ kind: 'junction', junctionId: id });
    spots.push({
      key,
      root: sets.find(key),
      position: doc.junctions[id]!.position,
      junctionId: id,
      order: spots.length,
    });
  }

  const describe = (spot: Spot): string =>
    spot.terminal !== undefined
      ? `${spot.terminal.ref}.${spot.terminal.terminal}`
      : `junction ${spot.junctionId}`;
  const highlight = (...items: Spot[]): { componentIds: string[]; junctionIds: string[] } => ({
    componentIds: items.flatMap((s) => (s.terminal ? [s.terminal.componentId] : [])),
    junctionIds: items.flatMap((s) => (s.junctionId ? [s.junctionId] : [])),
  });

  const nearMissTerminals = new Set<string>();
  const buckets = new Map<string, Spot[]>();
  const bucketKey = (x: number, y: number): string =>
    `${Math.floor(x / grid)},${Math.floor(y / grid)}`;
  for (const spot of spots) {
    const key = bucketKey(spot.position.x, spot.position.y);
    const list = buckets.get(key);
    if (list === undefined) buckets.set(key, [spot]);
    else list.push(spot);
  }
  for (const spot of spots) {
    const cx = Math.floor(spot.position.x / grid);
    const cy = Math.floor(spot.position.y / grid);
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        for (const other of buckets.get(`${cx + dx},${cy + dy}`) ?? []) {
          if (other.order <= spot.order || other.root === spot.root) continue;
          const gap = distance(spot.position, other.position);
          const bothTerminals = spot.terminal !== undefined && other.terminal !== undefined;
          const bothJunctions = spot.junctionId !== undefined && other.junctionId !== undefined;
          const limit = bothTerminals || bothJunctions ? EPSILON : grid;
          if (gap > limit) continue;
          if (spot.terminal) nearMissTerminals.add(spot.key);
          if (other.terminal) nearMissTerminals.add(other.key);
          report(
            'W_NEAR_MISS',
            `${describe(spot)} and ${describe(other)} are very close but not connected.`,
            {
              ...highlight(spot, other),
              suggestion:
                'Parts and wire ends connect only through a wire or a junction. Draw a wire between them.',
            },
          );
        }
      }
    }
  }
  // A terminal or junction lying on another net's wire looks connected but is not.
  // Only the wires near a spot can pass through it, so look those up rather than test every wire against every spot.
  const wireIndex = createWireIndex(validWires, grid, EPSILON);
  for (const spot of spots) {
    for (const wire of wireIndex.near(spot.position)) {
      if (sets.find(wire.key) === spot.root) continue;
      const first = wire.polyline[0]!;
      const last = wire.polyline[wire.polyline.length - 1]!;
      if (distance(spot.position, first) <= EPSILON || distance(spot.position, last) <= EPSILON)
        continue;
      if (segmentIndexAt(wire.polyline, spot.position, EPSILON) === -1) continue;
      if (spot.terminal) nearMissTerminals.add(spot.key);
      report(
        'W_NEAR_MISS',
        `${describe(spot)} lies on wire ${wire.id} but is not connected to it.`,
        {
          ...highlight(spot),
          wireIds: [wire.id],
          suggestion: 'Drop a wire end on the wire to create a junction.',
        },
      );
    }
  }

  for (const terminal of realTerminals) {
    if (attached.has(terminal.key) || nearMissTerminals.has(terminal.key)) continue;
    report(
      'W_UNCONNECTED_TERMINAL',
      `${terminal.ref} terminal ${terminal.terminal} is not connected.`,
      {
        elementIds: terminal.type === 'ground' ? [] : [terminal.ref],
        componentIds: [terminal.componentId],
        suggestion:
          'Connect it with a wire, or place an open-circuit marker if it is meant to be open.',
      },
    );
  }
  for (const net of nets.values()) {
    if (net.root === groundRoot || net.terminals.length !== 1 || net.markers > 0) continue;
    if (net.wires + net.labels === 0) continue;
    const only = net.terminals[0]!;
    report(
      'W_DANGLING_NET',
      `${only.ref} terminal ${only.terminal} connects to a wire that goes nowhere.`,
      {
        elementIds: [only.ref],
        componentIds: [only.componentId],
      },
    );
  }

  if (options.reportCrossings === true) {
    for (let i = 0; i < validWires.length; i += 1) {
      for (let j = i + 1; j < validWires.length; j += 1) {
        const a = validWires[i]!;
        const b = validWires[j]!;
        if (sets.find(a.key) === sets.find(b.key)) continue;
        if (polylinesCross(a.polyline, b.polyline)) {
          report(
            'I_CROSSING_NOT_CONNECTED',
            `Wires ${a.id} and ${b.id} cross but are not connected.`,
            {
              wireIds: [a.id, b.id],
              suggestion: 'Add a junction where they cross if they should be connected.',
            },
          );
        }
      }
    }
  }

  // --- 9. Result --------------------------------------------------------------------------
  const hasError = diagnostics.some((d) => d.severity === 'error');
  if (hasError || groundRoot === undefined) return { diagnostics, terminalNodes, junctionNodes };

  const nodeLabels: Record<NodeId, string[]> = {};
  for (const entry of labelEntries) {
    const node = nodeOfRoot.get(sets.find(entry.key));
    if (node === undefined) continue;
    const names = nodeLabels[node] ?? [];
    if (!names.includes(entry.name)) names.push(entry.name);
    nodeLabels[node] = names.sort(naturalCompare);
  }

  const circuit: Circuit = {
    id: doc.id,
    ground: GROUND_NODE,
    nodes: [GROUND_NODE, ...numbered.map((_, index) => `n${index + 1}`)],
    elements,
    ports,
    sourceMap,
    nodeLabels,
  };
  return { circuit, diagnostics, terminalNodes, junctionNodes };
}

function polylinesCross(a: readonly Point[], b: readonly Point[]): boolean {
  for (let i = 0; i < a.length - 1; i += 1) {
    for (let j = 0; j < b.length - 1; j += 1) {
      if (segmentsProperlyCross(a[i]!, a[i + 1]!, b[j]!, b[j + 1]!)) return true;
    }
  }
  return false;
}

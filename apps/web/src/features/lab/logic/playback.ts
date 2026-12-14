import { deriveWireFlows, wirePolyline, wireCurrent } from '@eee/circuit-engine';
import type { Point, SchematicDocument, TransientSolved, WireFlows } from '@eee/circuit-engine';

/**
 * Playback of a finished transient run (FR-S2, FR-S3). The engine solves once; everything here reads the stored
 * samples, so pausing, resuming and scrubbing never re-solve and never depend on the frame rate.
 */

/** How long a whole run lasts on screen at speed 1, in seconds. */
export const PLAYBACK_SECONDS = 8;

/** How far, in screen pixels, charge travels along a wire over the whole run, for the wire that moves most. */
export const FLOW_PIXELS_PER_RUN = 480;

/** Index of the last sample at or before `t`, clamped to the run. */
export function indexAt(time: readonly number[], t: number): number {
  if (time.length === 0 || t <= time[0]!) return 0;
  const last = time.length - 1;
  if (t >= time[last]!) return last;
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (time[mid]! <= t) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** The sample before `t`, the one after it, and how far `t` is between them (0 to 1). */
export function locate(
  time: readonly number[],
  t: number,
): { index: number; next: number; fraction: number } {
  const index = indexAt(time, t);
  const next = Math.min(index + 1, time.length - 1);
  const span = (time[next] ?? 0) - (time[index] ?? 0);
  const fraction = span > 0 ? Math.min(1, Math.max(0, (t - time[index]!) / span)) : 0;
  return { index, next, fraction };
}

function lerp(
  values: ArrayLike<number>,
  at: { index: number; next: number; fraction: number },
): number {
  const a = values[at.index] ?? 0;
  const b = values[at.next] ?? a;
  return a + (b - a) * at.fraction;
}

export interface ElementState {
  /** Voltage from the first terminal to the second. */
  voltage: number;
  /** Current into the first terminal. */
  current: number;
  /** Power the part absorbs. Negative means it delivers power, as a source does. */
  power: number;
}

export interface LabFrame {
  time: number;
  nodeVoltages: Record<string, number>;
  elements: Record<string, ElementState>;
  storedEnergy: number;
  /** Sum of the positive powers: what the circuit absorbs at this instant. */
  absorbed: number;
  /** Sum of the negative powers, as a positive number: what the sources deliver. */
  delivered: number;
}

/** Everything the screen shows at time `t`, interpolated between the stored samples. */
export function frameAt(result: TransientSolved, t: number): LabFrame {
  const at = locate(result.time, t);
  const nodeVoltages: Record<string, number> = {};
  for (const [node, values] of Object.entries(result.nodeVoltages))
    nodeVoltages[node] = lerp(values, at);
  const elements: Record<string, ElementState> = {};
  let absorbed = 0;
  let delivered = 0;
  for (const id of Object.keys(result.elementVoltages)) {
    const voltage = lerp(result.elementVoltages[id]!, at);
    const current = lerp(result.elementCurrents[id] ?? [], at);
    const power = voltage * current;
    elements[id] = { voltage, current, power };
    if (power >= 0) absorbed += power;
    else delivered -= power;
  }
  return {
    time: Math.min(Math.max(t, result.time[0] ?? 0), result.time[result.time.length - 1] ?? 0),
    nodeVoltages,
    elements,
    storedEnergy: lerp(result.storedEnergy, at),
    absorbed,
    delivered,
  };
}

/** One drawn wire with the data that moves its flow marks. */
export interface FlowLane {
  wireId: string;
  points: Point[];
  /** Current from the wire's `from` end to its `to` end at each sample. */
  current: Float64Array;
  /** Pixels the charge has travelled along the wire by each sample. Positive is from `from` to `to`. */
  travel: Float64Array;
}

export interface FlowModel {
  lanes: FlowLane[];
  /** The largest current in any wire at any sample, for scaling arrows. */
  maxCurrent: number;
  /** Wires the drawing does not determine, which are drawn without flow. */
  undetermined: string[];
}

/**
 * The flow marks move with the charge that has passed, not with a clock: a wire's marks travel in proportion to
 * the integral of its current. That makes them follow the physics (they slow as an RC current dies away and swing
 * back and forth in AC) and makes the picture a pure function of time, so it can be paused, scrubbed or replayed.
 * The scale is set by the wire that moves most charge back and forth, so that wire's marks travel
 * `FLOW_PIXELS_PER_RUN` pixels over the whole run and no wire moves faster than that.
 */
export function buildFlowModel(
  doc: SchematicDocument,
  flows: WireFlows,
  result: TransientSolved,
): FlowModel {
  const n = result.time.length;
  const lanes: FlowLane[] = [];
  let maxCurrent = 0;
  let maxVariation = 0;
  const raw: { wireId: string; points: Point[]; current: Float64Array; charge: Float64Array }[] =
    [];

  for (const wire of Object.values(doc.wires)) {
    const terms = flows.terms[wire.id];
    const points = wirePolyline(doc, wire);
    if (terms === undefined || points === undefined) continue;
    const current = new Float64Array(n);
    for (let k = 0; k < n; k += 1) {
      current[k] = wireCurrent(terms, (ref) => result.elementCurrents[ref]?.[k]);
      maxCurrent = Math.max(maxCurrent, Math.abs(current[k]!));
    }
    // Charge that has passed, by the trapezoid rule over the stored samples.
    const charge = new Float64Array(n);
    let variation = 0;
    for (let k = 1; k < n; k += 1) {
      const dq = 0.5 * (current[k]! + current[k - 1]!) * (result.time[k]! - result.time[k - 1]!);
      charge[k] = charge[k - 1]! + dq;
      variation += Math.abs(dq);
    }
    maxVariation = Math.max(maxVariation, variation);
    raw.push({ wireId: wire.id, points, current, charge });
  }

  const scale = maxVariation > 0 ? FLOW_PIXELS_PER_RUN / maxVariation : 0;
  for (const lane of raw) {
    const travel = new Float64Array(n);
    for (let k = 0; k < n; k += 1) travel[k] = lane.charge[k]! * scale;
    lanes.push({ wireId: lane.wireId, points: lane.points, current: lane.current, travel });
  }
  return { lanes, maxCurrent, undetermined: flows.undetermined };
}

/** Build the flow model straight from a document and its compiled terminal nodes. */
export function flowModelFor(
  doc: SchematicDocument,
  terminalNodes: Readonly<Record<string, string>>,
  result: TransientSolved,
): FlowModel {
  return buildFlowModel(doc, deriveWireFlows(doc, terminalNodes), result);
}

export interface LaneState {
  wireId: string;
  points: Point[];
  /** Current from the wire's `from` end to its `to` end now. */
  current: number;
  /** Current relative to the largest in the run, from 0 to 1. */
  strength: number;
  /** Distance the flow marks have moved along the wire, in pixels. */
  travel: number;
}

export function lanesAt(model: FlowModel, time: readonly number[], t: number): LaneState[] {
  const at = locate(time, t);
  return model.lanes.map((lane) => {
    const current = lerp(lane.current, at);
    return {
      wireId: lane.wireId,
      points: lane.points,
      current,
      strength: model.maxCurrent > 0 ? Math.min(1, Math.abs(current) / model.maxCurrent) : 0,
      travel: lerp(lane.travel, at),
    };
  });
}

export type SignalUnit = 'V' | 'A' | 'W';

export interface Signal {
  /** `n:<node>` for a node voltage, `v:`, `i:` or `p:` followed by the part's reference. */
  id: string;
  label: string;
  unit: SignalUnit;
  values: number[];
}

/** Every curve that can be plotted from a run: node voltages, and each part's voltage, current and power. */
export function signalsOf(result: TransientSolved): Signal[] {
  const signals: Signal[] = [];
  for (const [node, values] of Object.entries(result.nodeVoltages)) {
    signals.push({ id: `n:${node}`, label: `V(${node})`, unit: 'V', values });
  }
  for (const id of Object.keys(result.elementVoltages)) {
    const v = result.elementVoltages[id]!;
    const i = result.elementCurrents[id] ?? [];
    signals.push({ id: `v:${id}`, label: `V(${id})`, unit: 'V', values: v });
    signals.push({ id: `i:${id}`, label: `I(${id})`, unit: 'A', values: i });
    signals.push({
      id: `p:${id}`,
      label: `P(${id})`,
      unit: 'W',
      values: v.map((value, k) => value * (i[k] ?? 0)),
    });
  }
  return signals;
}

/** The curves shown when a run first appears: the first node voltage, or the first part's voltage and current. */
export function defaultProbes(result: TransientSolved): string[] {
  const node = Object.keys(result.nodeVoltages)[0];
  return node === undefined ? [] : [`n:${node}`];
}

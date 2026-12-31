import { GROUND_NODE } from '../compile/circuit.ts';
import type { Circuit, Element, ElementId, NodeId } from '../compile/circuit.ts';
import { ZERO } from '../complex/complex.ts';
import type { Complex } from '../complex/complex.ts';
import { createDiagnostic } from '../diagnostics/diagnostics.ts';
import type { Diagnostic } from '../diagnostics/diagnostics.ts';
import { factorize, solveRefined } from '../linalg/lu.ts';
import type { Factorization } from '../linalg/lu.ts';
import { unknownName } from '../mna/assemble.ts';
import { assembleLinear, linearTerminalCurrents } from '../mna/linear.ts';
import type { LinearSystem, ReactivePolicy } from '../mna/linear.ts';
import { COMPONENT_DEFS } from '../model/elements.ts';
import {
  companions,
  controlVoltages,
  deviceCurrents,
  isNonlinear,
  overdriven,
  skeleton,
} from '../nonlinear/devices.ts';
import { GMIN, NEWTON_DEFAULTS, limitControls, solveOperatingPoint } from '../nonlinear/newton.ts';
import { waveformEdges, waveformOf, waveformValue } from '../model/waveform.ts';
import type { WaveSide } from '../model/waveform.ts';
import { checkAcStructure } from '../structure/ac.ts';
import { NOISE_FLOOR, TOLERANCE, checkRelative, makeReport } from '../verify/report.ts';
import type { VerificationCheck, VerificationReport } from '../verify/report.ts';
import { ENGINE_VERSION } from '../version.ts';

/** Largest number of time steps in one simulation. */
export const MAX_TRANSIENT_STEPS = 200_000;
/** Largest `steps x unknowns`, which bounds the memory the convergence check needs. */
export const MAX_TRANSIENT_STORAGE = 10_000_000;
/** Largest `steps x unknowns^2`, which bounds the run time. */
export const MAX_TRANSIENT_WORK = 4e9;
/** How many backward Euler steps replace the first trapezoidal step after a jump. */
const BACKWARD_EULER_PARTS = 16;
/** How many times a step that does not settle is divided into sixteen again, before the run gives up. */
const MAX_SPLIT_DEPTH = 2;
/**
 * The tolerance of the Newton iteration at each time point. It is tighter than the one of the operating point, because
 * the checks of a time solve hold Kirchhoff's current law to a part in a billion, and the current of a junction moves
 * by its conductance times the error in its voltage.
 */
const TIME_NEWTON = { reltol: 1e-9, vntol: 1e-6 } as const;
/** Largest number of jumps (edges of square, pulse and sawtooth sources) in one simulation. */
export const MAX_TRANSIENT_EDGES = 200_000;
export const DEFAULT_OUTPUT_POINTS = 2000;
export const MAX_OUTPUT_POINTS = 20_000;
/** The estimated integration error, relative to the signal's peak, below which a run is called verified. */
export const CONVERGENCE_TOLERANCE = 1e-3;

export type InitialConditions = 'dc' | 'zero' | 'specified';

export interface TransientOptions {
  stopTime: number;
  timeStep: number;
  /**
   * `zero`: every capacitor voltage and inductor current starts at zero. `specified`: they start at
   * the parts' `initialVoltage` and `initialCurrent`. `dc`: they start at the DC operating point with
   * sources at their DC values, and the AC parts of the sources switch on at t = 0.
   */
  initial: InitialConditions;
  maxOutputPoints?: number;
}

export interface TransientSolved {
  status: 'ok';
  timeStep: number;
  stopTime: number;
  steps: number;
  initial: InitialConditions;
  /** Output sample times. Samples are every `sampleStride`-th step, and always include the first and last. */
  time: number[];
  sampleStride: number;
  /** Number of jumps of the sources that the run restarted from. Zero when every source is smooth. */
  restarts: number;
  nodeVoltages: Record<NodeId, number[]>;
  /** Voltage across the first two terminals of each element, `V(first) - V(second)`. */
  elementVoltages: Record<ElementId, number[]>;
  /** Current into the first terminal of each element. A coupled pair's second winding is under `id:2`. */
  elementCurrents: Record<ElementId, number[]>;
  /** Energy held in capacitors and inductors, in joules. */
  storedEnergy: number[];
  /** Estimated integration error relative to the peak voltage and the peak current (from comparing with a run at twice the step). */
  estimatedError: { voltage: number; current: number };
  verification: VerificationReport;
  diagnostics: Diagnostic[];
  engineVersion: string;
}

export interface TransientFailed {
  status: 'failed';
  diagnostics: Diagnostic[];
  engineVersion: string;
}

export type TransientResult = TransientSolved | TransientFailed;

function failed(diagnostics: Diagnostic[]): TransientResult {
  return { status: 'failed', diagnostics, engineVersion: ENGINE_VERSION };
}

/**
 * Value of an independent source at time t: its DC value, or its waveform (`shape`, default a sine:
 * offset plus A cos(2π f t + φ)). At a jump of the waveform, `side` picks the value just before or
 * just after it, and a time within `snap` seconds of the jump counts as being at it.
 */
export function sourceAt(
  element: Element,
  time: number,
  side: WaveSide = 'after',
  snap = 0,
): number {
  switch (element.type) {
    case 'dc_voltage':
      return element.params['voltage'] as number;
    case 'dc_current':
      return element.params['current'] as number;
    case 'ac_voltage':
    case 'ac_current':
      return waveformValue(waveformOf(element.params), time, side, snap);
    default:
      return 0;
  }
}

/** A capacitor, an inductor, or one winding of a coupled pair: the parts that carry state. */
interface Slot {
  key: string;
  kind: 'capacitor' | 'inductor' | 'winding';
  element: Element;
  positive: NodeId;
  negative: NodeId;
}

interface SlotValue {
  v: number;
  i: number;
}

function slotsOf(circuit: Circuit): Slot[] {
  const slots: Slot[] = [];
  for (const element of circuit.elements) {
    if (element.type === 'capacitor' || element.type === 'inductor') {
      slots.push({
        key: element.id,
        kind: element.type,
        element,
        positive: element.nodes['A']!,
        negative: element.nodes['B']!,
      });
    } else if (element.type === 'coupled_inductors') {
      slots.push(
        {
          key: `${element.id}:1`,
          kind: 'winding',
          element,
          positive: element.nodes['A1']!,
          negative: element.nodes['B1']!,
        },
        {
          key: `${element.id}:2`,
          kind: 'winding',
          element,
          positive: element.nodes['A2']!,
          negative: element.nodes['B2']!,
        },
      );
    }
  }
  return slots;
}

const c = (re: number): Complex => ({ re, im: 0 });

type StepMode =
  | { kind: 'init'; initial: ReadonlyMap<string, SlotValue> }
  | { kind: 'be'; h: number }
  | { kind: 'tr'; h: number };

/**
 * Companion models. Each reactive relation is written as `v*V + i*I = rhs` for the assembler:
 *   capacitor   i = C dv/dt    trapezoidal: i - (2C/h) v = -(2C/h) v0 - i0
 *   inductor    v = L di/dt    trapezoidal: v - (2L/h) i = -(2L/h) i0 - v0
 * Backward Euler (`be`) is used only for the very short step that finds the state at t = 0 when the
 * exact one is singular (see `simulate`): capacitor i - (C/h) v = -(C/h) v0, inductor v - (L/h) i = -(L/h) i0.
 *   coupled     v_k = sum_j L_kj di_j/dt, the same way with the inductance matrix.
 * `init` fixes capacitor voltages and inductor currents to find the consistent state at t = 0.
 */
function transientPolicy(
  mode: StepMode,
  time: number,
  previous: ReadonlyMap<string, SlotValue>,
  side: WaveSide = 'after',
  snap = 0,
): ReactivePolicy {
  const prev = (key: string): SlotValue => previous.get(key) ?? { v: 0, i: 0 };
  const num = (element: Element, key: string): number => element.params[key] as number;
  return {
    capacitor: (element) => {
      const C = num(element, 'capacitance');
      if (mode.kind === 'init')
        return { v: c(1), i: ZERO, rhs: c(mode.initial.get(element.id)?.v ?? 0) };
      const p = prev(element.id);
      if (mode.kind === 'be') return { v: c(-C / mode.h), i: c(1), rhs: c((-C / mode.h) * p.v) };
      return { v: c((-2 * C) / mode.h), i: c(1), rhs: c(((-2 * C) / mode.h) * p.v - p.i) };
    },
    inductor: (element) => {
      const L = num(element, 'inductance');
      if (mode.kind === 'init')
        return { v: ZERO, i: c(1), rhs: c(mode.initial.get(element.id)?.i ?? 0) };
      const p = prev(element.id);
      if (mode.kind === 'be') return { v: c(1), i: c(-L / mode.h), rhs: c((-L / mode.h) * p.i) };
      return { v: c(1), i: c((-2 * L) / mode.h), rhs: c(((-2 * L) / mode.h) * p.i - p.v) };
    },
    coupled: (element) => {
      const l1 = num(element, 'inductance1');
      const l2 = num(element, 'inductance2');
      const m = num(element, 'coupling') * Math.sqrt(l1 * l2);
      const k1 = `${element.id}:1`;
      const k2 = `${element.id}:2`;
      if (mode.kind === 'init') {
        return [
          { v: ZERO, self: c(1), mutual: ZERO, rhs: c(mode.initial.get(k1)?.i ?? 0) },
          { v: ZERO, self: c(1), mutual: ZERO, rhs: c(mode.initial.get(k2)?.i ?? 0) },
        ];
      }
      const a = (mode.kind === 'be' ? 1 : 2) / mode.h;
      const p1 = prev(k1);
      const p2 = prev(k2);
      const history = (self: number, own: SlotValue, other: SlotValue, mutual: number): number =>
        -a * (self * own.i + mutual * other.i) - (mode.kind === 'be' ? 0 : own.v);
      return [
        { v: c(1), self: c(-a * l1), mutual: c(-a * m), rhs: c(history(l1, p1, p2, m)) },
        { v: c(1), self: c(-a * l2), mutual: c(-a * m), rhs: c(history(l2, p2, p1, m)) },
      ];
    },
    voltageSource: (element) => c(sourceAt(element, time, side, snap)),
    currentSource: (element) => c(sourceAt(element, time, side, snap)),
  };
}

function valueAt(system: LinearSystem, x: Float64Array, node: NodeId): number {
  if (node === GROUND_NODE) return 0;
  const index = system.nodeIndex.get(node);
  return index === undefined ? 0 : x[index]!;
}

function readSlots(
  slots: readonly Slot[],
  system: LinearSystem,
  x: Float64Array,
): Map<string, SlotValue> {
  const out = new Map<string, SlotValue>();
  for (const slot of slots) {
    out.set(slot.key, {
      v: valueAt(system, x, slot.positive) - valueAt(system, x, slot.negative),
      i: x[system.branchIndex.get(slot.key)!]!,
    });
  }
  return out;
}

/** Energy held in the reactive parts, from their voltages and currents. */
function storedEnergy(slots: readonly Slot[], values: ReadonlyMap<string, SlotValue>): number {
  let energy = 0;
  for (const slot of slots) {
    const value = values.get(slot.key)!;
    const el = slot.element;
    if (slot.kind === 'capacitor')
      energy += 0.5 * (el.params['capacitance'] as number) * value.v ** 2;
    else if (slot.kind === 'inductor')
      energy += 0.5 * (el.params['inductance'] as number) * value.i ** 2;
    else if (slot.key.endsWith(':1')) {
      const l1 = el.params['inductance1'] as number;
      const l2 = el.params['inductance2'] as number;
      const m = (el.params['coupling'] as number) * Math.sqrt(l1 * l2);
      const i1 = value.i;
      const i2 = values.get(`${el.id}:2`)!.i;
      energy += 0.5 * (l1 * i1 * i1 + 2 * m * i1 * i2 + l2 * i2 * i2);
    }
  }
  return energy;
}

/**
 * The energy the reactive parts take in during one step from `before` to `after`. Trapezoidal: exactly
 * dt * mean(v) * mean(i). Backward Euler: a capacitor takes dt * mean(v) * i_after, an inductor or winding
 * dt * v_after * mean(i).
 */
function energyTaken(
  method: 'tr' | 'be',
  dt: number,
  before: ReadonlyMap<string, SlotValue>,
  after: ReadonlyMap<string, SlotValue>,
  slots: readonly Slot[],
): number {
  let taken = 0;
  for (const slot of slots) {
    const a = before.get(slot.key)!;
    const b = after.get(slot.key)!;
    if (method === 'tr') taken += dt * ((a.v + b.v) / 2) * ((a.i + b.i) / 2);
    else if (slot.kind === 'capacitor') taken += dt * ((a.v + b.v) / 2) * b.i;
    else taken += dt * b.v * ((a.i + b.i) / 2);
  }
  return taken;
}

interface Sample {
  index: number;
  time: number;
  system: LinearSystem;
  x: Float64Array;
  policy: ReactivePolicy;
}

interface RunSummary {
  ok: true;
  maxResidual: number;
  /** Number of restarts, one for each jump of a source that the run passed. */
  restarts: number;
  /** Stored energy at t = 0 and at the end, and the energy the reactive parts took in between. */
  energy: { start: number; end: number; flow: number; magnitude: number };
}

type Failure = { ok: false; diagnostics: Diagnostic[] };

/**
 * Integrate from t = 0 for `steps` steps of size `h` by the trapezoidal rule, which is second order and
 * does not damp. It starts from the state just after t = 0 (capacitor currents and inductor voltages
 * included), found by solving with capacitor voltages and inductor currents held at their initial values,
 * so a source switched on at t = 0 does not make the first step inconsistent. The matrix is the same for
 * every step, so it is factored once; each step assembles only to get its right-hand side and to check
 * its residual.
 *
 * The trapezoidal rule assumes the sources are smooth across a step. At a jump of a source (`edges`,
 * the times at which a square, pulse or sawtooth waveform jumps) it would ring: it keeps the capacitor
 * currents and inductor voltages from before the jump. So the run arrives at each jump with the value
 * just before it, then restarts from the state at that instant, exactly as at t = 0: capacitor voltages
 * and inductor currents are carried over, and everything else is solved again with the value just after
 * the jump. A jump that falls between two output samples is reached by a shorter step, and the next
 * sample by another short step, so the output stays on the regular grid and the edge is exact whether
 * or not it lands on a grid point.
 */
function simulate(
  circuit: Circuit,
  slots: readonly Slot[],
  initial: ReadonlyMap<string, SlotValue>,
  h: number,
  steps: number,
  edges: readonly number[],
  onSample: (sample: Sample) => void,
): RunSummary | Failure {
  const singular = (system: LinearSystem, column: number): Failure => ({
    ok: false,
    diagnostics: [
      createDiagnostic(
        'E_ZERO_DETERMINANT',
        `The equations cannot be solved: ${unknownName(system.unknowns[column]!)} is not determined by the rest of the circuit.`,
        {
          suggestion:
            'Look for a loop of capacitors and voltage sources, a cutset of inductors and current sources, or a part with no feedback path.',
        },
      ),
    ],
  });
  const notFinite = (message: string, suggestion?: string): Failure => ({
    ok: false,
    diagnostics: [
      createDiagnostic(
        'E_ZERO_DETERMINANT',
        message,
        suggestion === undefined ? {} : { suggestion },
      ),
    ],
  });

  /** Times closer than this are the same time. */
  const tolerance = h * 1e-6;
  /** The largest voltage a voltage source can have, to judge a state that is nearly zero by. */
  const sourceScale = Math.max(
    0,
    ...circuit.elements
      .filter((e) => e.type === 'dc_voltage' || e.type === 'ac_voltage')
      .map((e) =>
        e.type === 'dc_voltage'
          ? Math.abs(e.params['voltage'] as number)
          : Math.abs(e.params['amplitude'] as number) +
            Math.abs((e.params['dcOffset'] as number | undefined) ?? 0),
      ),
  );
  const solveWith = (
    factorization: Factorization | undefined,
    sys: LinearSystem,
  ): { x: Float64Array; residual: number } => {
    if (factorization === undefined) return { x: new Float64Array(0), residual: 0 };
    const solved = solveRefined(factorization, sys.matrix.re, sys.b.re);
    return { x: solved.x, residual: solved.relativeResidual };
  };

  // With nonlinear devices every solve is a Newton iteration on linear elements that stand for them (docs/virtual-lab/04
  // section 7.2); without them it is the one linear solve, with its matrix kept for the next step of the same length.
  const devices = circuit.elements.filter(isNonlinear);
  const memoryless = !circuit.elements.some(
    (e) => e.type === 'capacitor' || e.type === 'inductor' || e.type === 'coupled_inductors',
  );
  const fixed =
    devices.length === 0 ? circuit.elements : circuit.elements.filter((e) => !isNonlinear(e));
  const gmins: Element[] =
    devices.length === 0
      ? []
      : circuit.nodes
          .filter((node) => node !== GROUND_NODE)
          .map((node) => ({
            id: `gmin#${node}`,
            type: 'resistor' as const,
            nodes: { A: node, B: GROUND_NODE },
            params: { resistance: 1 / conductanceToGround },
          }));
  const limits = new Map<string, number[]>();
  let warm = new Map<string, number>();
  const factors = new Map<string, Factorization>();
  type Attempt =
    | { ok: true; system: LinearSystem; x: Float64Array; residual: number }
    | { ok: false; failure?: Failure; system?: LinearSystem; column?: number };
  const attempt = (policy: ReactivePolicy, key?: string): Attempt => {
    if (devices.length === 0) {
      const system = assembleLinear(circuit, policy);
      let factor: Factorization | undefined;
      if (system.size > 0) {
        factor = key === undefined ? undefined : factors.get(key);
        if (factor === undefined) {
          const f = factorize(system.matrix.re, system.size);
          if (!f.ok) return { ok: false, system, column: f.column };
          factor = f.factorization;
          if (key !== undefined) factors.set(key, factor);
        }
      }
      return { ok: true, system, ...solveWith(factor, system) };
    }
    let voltages = warm;
    const volt = (node: string): number => (node === GROUND_NODE ? 0 : (voltages.get(node) ?? 0));
    for (let iteration = 1; iteration <= NEWTON_DEFAULTS.maxIterations; iteration += 1) {
      const standIns: Element[] = [];
      for (const device of devices) {
        const proposed = controlVoltages(device, volt);
        const limited = limitControls(device, proposed, limits.get(device.id) ?? proposed);
        limits.set(device.id, limited);
        standIns.push(...companions(device, limited));
      }
      const system = assembleLinear(
        { ...circuit, elements: [...fixed, ...gmins, ...standIns] },
        policy,
      );
      const f = system.size > 0 ? factorize(system.matrix.re, system.size) : undefined;
      if (f !== undefined && !f.ok) return { ok: false, system, column: f.column };
      const solved = solveWith(f?.ok === true ? f.factorization : undefined, system);
      const next = new Map<string, number>();
      let converged = true;
      for (const node of circuit.nodes) {
        if (node === GROUND_NODE) continue;
        const index = system.nodeIndex.get(node);
        const vn = index === undefined ? 0 : solved.x[index]!;
        const vo = voltages.get(node) ?? 0;
        next.set(node, vn);
        if (!Number.isFinite(vn)) {
          return { ok: false, failure: notFinite(`The solution stopped being finite.`) };
        }
        if (
          Math.abs(vn - vo) >
          TIME_NEWTON.reltol * Math.max(Math.abs(vn), Math.abs(vo)) + TIME_NEWTON.vntol
        )
          converged = false;
      }
      voltages = next;
      const at = (node: string): number => (node === GROUND_NODE ? 0 : (next.get(node) ?? 0));
      for (const device of devices) {
        const now = controlVoltages(device, at);
        const used = limits.get(device.id)!;
        if (
          now.some(
            (v, k) => Math.abs(v - used[k]!) > TIME_NEWTON.reltol * Math.abs(v) + TIME_NEWTON.vntol,
          )
        )
          converged = false;
      }
      if (converged) {
        // A junction that the circuit drives past what its equation can give has no current worth reporting: refuse it, as the
        // operating point does, rather than integrate a made-up number.
        // A circuit with a capacitor or an inductor remembers: the inrush into a capacitor from a source is bounded by the step,
        // and the estimate of the integration error says whether the step was fine enough. Without one the circuit is a DC
        // problem at every instant, and the DC rule applies.
        const driven = memoryless
          ? devices.filter((d) => overdriven(d, controlVoltages(d, at)))
          : [];
        if (driven.length > 0) {
          return {
            ok: false,
            failure: {
              ok: false,
              diagnostics: [
                createDiagnostic(
                  'E_NO_CONVERGENCE',
                  `${driven.map((d) => d.id).join(', ')} would carry a current beyond what its equation can give: its junction is driven by the circuit with nothing to limit the current.`,
                  {
                    elementIds: driven.map((d) => d.id),
                    suggestion:
                      'Put a resistance in series with it, or limit the current of the source that drives it.',
                  },
                ),
              ],
            },
          };
        }
        warm = next;
        return { ok: true, system, ...solved };
      }
    }
    return {
      ok: false,
      failure: {
        ok: false,
        diagnostics: [
          createDiagnostic(
            'E_NO_CONVERGENCE',
            `The nonlinear devices did not settle in ${NEWTON_DEFAULTS.maxIterations} iterations at this time point.`,
            {
              elementIds: devices.map((d) => d.id),
              suggestion:
                'Use a smaller time step, or put a resistance in series with the device that is driven hardest.',
            },
          ),
        ],
      },
    };
  };

  /**
   * The state at `time`, given capacitor voltages and inductor currents `from`, with sources at their
   * value just after `time`. At t = 0 (`strict`) the result must keep those values; at a restart a
   * capacitor straight across a source may legitimately jump.
   */
  const startAt = (
    time: number,
    from: ReadonlyMap<string, SlotValue>,
    strict: boolean,
  ):
    | {
        ok: true;
        system: LinearSystem;
        x: Float64Array;
        policy: ReactivePolicy;
        residual: number;
        /** The energy the reactive parts took in during the short step of the fallback. Zero for an exact start. */
        taken: number;
      }
    | Failure => {
    let policy = transientPolicy(
      { kind: 'init', initial: from },
      time,
      new Map(),
      'after',
      tolerance,
    );
    const tried = attempt(policy);
    let system: LinearSystem;
    let x: Float64Array;
    let residual: number;
    let taken = 0;
    if (tried.ok) {
      ({ system, x, residual } = tried);
    } else {
      if (tried.failure !== undefined) return tried.failure;
      // The state here is not unique: for example a capacitor sits directly across a voltage source,
      // so its current is not determined by the voltages alone. Take one backward Euler step of
      // a millionth of the time step instead. It is consistent when the initial values are, and the check
      // below rejects them when they are not.
      const epsilon = h * 1e-6;
      policy = transientPolicy(
        { kind: 'be', h: epsilon },
        time + epsilon,
        from,
        'after',
        tolerance,
      );
      const second = attempt(policy);
      if (!second.ok) return second.failure ?? singular(second.system!, second.column!);
      ({ system, x, residual } = second);
      if (strict) {
        const conflict = initialConflict(slots, system, x, from, sourceScale, epsilon);
        if (conflict !== undefined) return { ok: false, diagnostics: [conflict] };
      }
      taken = energyTaken('be', epsilon, from, readSlots(slots, system, x), slots);
    }
    if (!x.every(Number.isFinite)) {
      return notFinite('The initial state contains values that are not finite numbers.');
    }
    return { ok: true, system, x, policy, residual, taken };
  };

  const first = startAt(0, initial, true);
  if (!first.ok) return first;
  let { system, x, policy } = first;
  let maxResidual = first.residual;
  onSample({ index: 0, time: 0, system, x, policy });
  let state = readSlots(slots, system, x);

  // The energy at the start is that of the initial values; the short step of a fallback start is accounted for in `flow`.
  const energyStart = storedEnergy(slots, initial);
  let flow = first.taken;
  let magnitude = Math.abs(first.taken);
  let restarts = 0;

  /**
   * Advance the state to `at` by one step of length `dt`, with sources at their value on `side`.
   * `method` is the trapezoidal rule, or backward Euler (see `advance`).
   */
  const advanceOnce = (
    dt: number,
    at: number,
    side: WaveSide,
    method: 'tr' | 'be',
  ): Failure | undefined => {
    policy = transientPolicy({ kind: method, h: dt }, at, state, side, tolerance);
    const solvedStep = attempt(policy, `${method}:${dt}`);
    if (!solvedStep.ok)
      return solvedStep.failure ?? singular(solvedStep.system!, solvedStep.column!);
    system = solvedStep.system;
    x = solvedStep.x;
    const residual = solvedStep.residual;
    maxResidual = Math.max(maxResidual, residual);
    if (!x.every(Number.isFinite)) {
      return notFinite(
        `The solution stopped being finite at t = ${at} s.`,
        'Reduce the time step, or check the circuit for a source driving a resonance with no loss.',
      );
    }
    const next = readSlots(slots, system, x);
    const taken = energyTaken(method, dt, state, next, slots);
    flow += taken;
    magnitude += Math.abs(taken);
    state = next;
    return undefined;
  };
  /**
   * True right after a restart. A run with sources starts as one: they switch on at t = 0, and the capacitor currents
   * and inductor voltages found there need not be those of the smooth solution that follows. The trapezoidal
   * rule would keep the difference for ever as a ringing at every step, on any part whose time constant is shorter
   * than the step (a small capacitance behind a small resistance). Backward Euler for the first step removes it.
   * A circuit without sources, such as an LC loop that starts charged, has nothing switching on, and keeps the
   * trapezoidal rule's exact energy balance from the first step.
   */
  let fresh = circuit.elements.some((e) =>
    ['dc_voltage', 'dc_current', 'ac_voltage', 'ac_current'].includes(e.type),
  );
  /**
   * Advance from `from` to `at`. The first step after a restart is taken as a few backward Euler
   * steps instead of a trapezoidal one. The trapezoidal rule does not damp: when the step is longer
   * than a circuit's time constant it keeps the part of the solution that the jump has just made
   * wrong, alternating in sign (ringing). Backward Euler damps it fully. The step is divided so that
   * the loss of accuracy, which is first order, stays small.
   */
  const lostConvergence = (failure: Failure | undefined): boolean =>
    failure?.diagnostics.some((d) => d.code === 'E_NO_CONVERGENCE') === true;
  const inParts = (
    from: number,
    at: number,
    dt: number,
    side: WaveSide,
    depth = 0,
  ): Failure | undefined => {
    const sub = Number((dt / BACKWARD_EULER_PARTS).toPrecision(9));
    for (let part = 1; part <= BACKWARD_EULER_PARTS; part += 1) {
      const last = part === BACKWARD_EULER_PARTS;
      const end = last ? at : from + part * sub;
      const start = from + (part - 1) * sub;
      const failure = advanceOnce(sub, end, last ? side : 'after', 'be');
      // A part that does not settle is divided again, a few times: the steps are then as short as the switching needs.
      if (lostConvergence(failure) && depth < MAX_SPLIT_DEPTH) {
        const again = inParts(start, end, sub, last ? side : 'after', depth + 1);
        if (again !== undefined) return again;
      } else if (failure !== undefined) return failure;
    }
    return undefined;
  };
  const advance = (from: number, at: number, dt: number, side: WaveSide): Failure | undefined => {
    if (!fresh) {
      const failure = advanceOnce(dt, at, side, 'tr');
      // A device that switches inside a step (a diode turning on or off as a rectifier's secondary crosses the voltage of its
      // capacitor) can give the Newton iteration two answers to alternate between. The same interval in sixteen backward Euler
      // steps, which damp and are short enough to follow the switching, settles where the one step does not.
      return lostConvergence(failure) ? inParts(from, at, dt, side) : failure;
    }
    fresh = false;
    return inParts(from, at, dt, side);
  };
  const restart = (at: number): Failure | undefined => {
    const restarted = startAt(at, state, false);
    if (!restarted.ok) return restarted;
    ({ system, x, policy } = restarted);
    maxResidual = Math.max(maxResidual, restarted.residual);
    flow += restarted.taken;
    magnitude += Math.abs(restarted.taken);
    state = readSlots(slots, system, x);
    restarts += 1;
    fresh = true;
    return undefined;
  };

  let time = 0;
  let edge = 0;
  for (let step = 1; step <= steps; step += 1) {
    const target = step * h;
    // Jumps strictly inside this step.
    for (; edge < edges.length; edge += 1) {
      const at = edges[edge]!;
      if (at <= time + tolerance) continue;
      if (at >= target - tolerance) break;
      const dt = Number((at - time).toPrecision(9));
      const failure = advance(time, at, dt, 'before') ?? restart(at);
      if (failure !== undefined) return failure;
      time = at;
    }
    const atEdge = edge < edges.length && Math.abs(edges[edge]! - target) <= tolerance;
    const remaining = target - time;
    const dt = Math.abs(remaining - h) <= tolerance ? h : Number(remaining.toPrecision(9));
    const failure =
      advance(time, target, dt, atEdge ? 'before' : 'after') ??
      (atEdge ? restart(target) : undefined);
    if (failure !== undefined) return failure;
    if (atEdge) edge += 1;
    time = target;
    onSample({ index: step, time, system, x, policy });
  }
  return {
    ok: true,
    maxResidual,
    restarts,
    energy: { start: energyStart, end: storedEnergy(slots, state), flow, magnitude },
  };
}

/**
 * After the short start-up step, capacitor voltages and inductor currents should still be where they
 * were put. If the circuit forces them elsewhere, the initial values contradict the circuit, for example
 * a capacitor charged to 0 V directly across a 5 V source.
 */
function initialConflict(
  slots: readonly Slot[],
  system: LinearSystem,
  x: Float64Array,
  initial: ReadonlyMap<string, SlotValue>,
  sourceScale: number,
  epsilon: number,
): Diagnostic | undefined {
  const values = readSlots(slots, system, x);
  // A circuit whose sources are all at zero at t = 0 has no voltage to compare with, so the sources' own size is the scale.
  let voltageScale = Math.max(NOISE_FLOOR, sourceScale);
  // A current of a microampere is no current here: the leakage of a junction or the conductance that keeps a node in the matrix. Without
  // a floor, a circuit that starts at rest with its sources at zero would have the picoampere compared with the noise itself.
  let currentScale = Math.max(NOISE_FLOOR, 1e-6);
  for (let k = 0; k < x.length; k += 1) {
    if (system.unknowns[k]!.kind === 'node') voltageScale = Math.max(voltageScale, Math.abs(x[k]!));
    else currentScale = Math.max(currentScale, Math.abs(x[k]!));
  }
  for (const slot of slots) {
    const start = initial.get(slot.key)!;
    const now = values.get(slot.key)!;
    const isVoltage = slot.kind === 'capacitor';
    // A current that rises from rest through the start-up step is the circuit working, not a conflict: the most a source can make an
    // inductance take in the time of the step is its voltage over the inductance, times the step. Only a jump past that is forced.
    const rise = isVoltage ? 0 : (10 * sourceScale * epsilon) / smallestInductance(slot.element);
    const moved = isVoltage
      ? Math.abs(now.v - start.v) / voltageScale
      : Math.max(0, Math.abs(now.i - start.i) - rise) / currentScale;
    if (moved > 1e-4) {
      const what = isVoltage
        ? `the voltage across ${slot.element.id} is forced to ${now.v} V, not its initial ${start.v} V`
        : `the current through ${slot.element.id} is forced to ${now.i} A, not its initial ${start.i} A`;
      return createDiagnostic(
        'E_INVALID_VALUE',
        `The initial conditions contradict the circuit: ${what}.`,
        {
          elementIds: [slot.element.id],
          suggestion:
            'Start from the DC operating point, or give initial values the circuit allows.',
        },
      );
    }
  }
  return undefined;
}

/** The least inductance a current meets in an inductor or a coupled pair: the leakage inductance of a pair that is not coupled fully. */
function smallestInductance(element: Element): number {
  if (element.type === 'inductor') return Math.max(1e-30, element.params['inductance'] as number);
  const k = Math.min(0.999999, (element.params['coupling'] as number | undefined) ?? 1);
  const l = Math.min(
    element.params['inductance1'] as number,
    element.params['inductance2'] as number,
  );
  return Math.max(1e-30, l * (1 - k * k));
}

/** Initial values of the reactive parts for the chosen mode, or the reason there are none. */
function initialValues(
  circuit: Circuit,
  slots: readonly Slot[],
  mode: InitialConditions,
): { ok: true; values: Map<string, SlotValue> } | { ok: false; diagnostics: Diagnostic[] } {
  const values = new Map<string, SlotValue>();
  if (mode === 'dc') {
    const dc = solveOperatingPoint(circuit);
    if (dc.status !== 'ok') {
      return {
        ok: false,
        diagnostics: [
          ...dc.diagnostics,
          createDiagnostic(
            'E_INVALID_VALUE',
            'The DC operating point needed for the initial state could not be found.',
            {
              suggestion: 'Start from zero or specified initial conditions instead.',
            },
          ),
        ],
      };
    }
    for (const slot of slots) {
      const result = dc.elements[slot.element.id]!;
      if (slot.kind === 'capacitor') values.set(slot.key, { v: result.voltage, i: 0 });
      else if (slot.kind === 'inductor') values.set(slot.key, { v: 0, i: result.current });
      else
        values.set(slot.key, {
          v: 0,
          i: result.terminalCurrents[slot.key.endsWith(':1') ? 'A1' : 'A2']!,
        });
    }
    return { ok: true, values };
  }
  for (const slot of slots) {
    if (mode === 'specified' && slot.kind === 'capacitor') {
      values.set(slot.key, {
        v: (slot.element.params['initialVoltage'] as number | undefined) ?? 0,
        i: 0,
      });
    } else if (mode === 'specified' && slot.kind === 'inductor') {
      values.set(slot.key, {
        v: 0,
        i: (slot.element.params['initialCurrent'] as number | undefined) ?? 0,
      });
    } else if (mode === 'specified' && slot.kind === 'winding') {
      values.set(slot.key, {
        v: 0,
        i:
          (slot.element.params[slot.key.endsWith(':1') ? 'initialCurrent1' : 'initialCurrent2'] as
            number | undefined) ?? 0,
      });
    } else {
      values.set(slot.key, { v: 0, i: 0 });
    }
  }
  return { ok: true, values };
}

/** Number of steps for a stop time and step: rounded up to a whole, even number so the check at twice the step lines up. */
export function stepCount(stopTime: number, timeStep: number): number {
  const steps = Math.ceil(stopTime / timeStep - 1e-9);
  return Math.max(2, steps % 2 === 0 ? steps : steps + 1);
}

/**
 * The conductance to ground that every node keeps while the devices of a circuit are iterated on. A circuit that has a part
 * floating on its own (the secondary of a transformer behind a rectifier, in the half-cycles when every diode is off) has
 * nothing to fix its voltage but this, and at the usual picosiemens the iteration moves it by volts for a nanoampere of
 * rounding and never settles. A run that does not settle is made again with a stronger one: a nanosiemens, then ten, each
 * a gigaohm or so to ground, which the circuit's own resistances do not feel unless they are megohms.
 */
const GROUND_LEAKS = [GMIN, 1e-10, 1e-9] as const;
let conductanceToGround: number = GMIN;

/**
 * Time-domain analysis by trapezoidal integration of the companion models.
 *
 * The step is adjusted slightly so that `stopTime` is reached after an even number of equal steps.
 * The result is verified by: Kirchhoff's current law on the output samples, the linear-system residual
 * at every step, the energy the reactive parts take in (which the trapezoidal rule reproduces exactly),
 * and an error estimate from a second run at twice the step. A run whose estimated error exceeds
 * 0.1% of the peak value is reported as not verified, with the step that is too coarse as the likely cause.
 */
export function solveTransient(circuit: Circuit, options: TransientOptions): TransientResult {
  let result = solveTransientOnce(circuit, options);
  for (const leak of GROUND_LEAKS.slice(1)) {
    if (
      result.status !== 'failed' ||
      !circuit.elements.some(isNonlinear) ||
      !result.diagnostics.some((d) => d.code === 'E_NO_CONVERGENCE')
    )
      break;
    conductanceToGround = leak;
    try {
      const again = solveTransientOnce(circuit, options);
      if (again.status === 'ok') result = again;
    } finally {
      conductanceToGround = GMIN;
    }
  }
  return result;
}

function solveTransientOnce(circuit: Circuit, options: TransientOptions): TransientResult {
  const { stopTime, timeStep } = options;
  if (!(Number.isFinite(stopTime) && stopTime > 0)) {
    return failed([
      createDiagnostic('E_INVALID_VALUE', 'The stop time must be a positive number of seconds.'),
    ]);
  }
  if (!(Number.isFinite(timeStep) && timeStep > 0)) {
    return failed([
      createDiagnostic('E_INVALID_VALUE', 'The time step must be a positive number of seconds.'),
    ]);
  }
  if (timeStep > stopTime) {
    return failed([
      createDiagnostic('E_INVALID_VALUE', 'The time step must not be longer than the stop time.'),
    ]);
  }
  const maxPoints = options.maxOutputPoints ?? DEFAULT_OUTPUT_POINTS;
  if (!Number.isInteger(maxPoints) || maxPoints < 2 || maxPoints > MAX_OUTPUT_POINTS) {
    return failed([
      createDiagnostic(
        'E_INVALID_VALUE',
        `The number of output points must be a whole number from 2 to ${MAX_OUTPUT_POINTS}.`,
      ),
    ]);
  }

  // The checks of how the circuit is connected know nothing of devices, so they see each one as the resistors that join its terminals.
  const structural = checkAcStructure(
    circuit.elements.some(isNonlinear)
      ? {
          ...circuit,
          elements: circuit.elements.flatMap((e) => (isNonlinear(e) ? skeleton(e) : [e])),
        }
      : circuit,
  );
  if (structural.length > 0) return failed(structural);

  const steps = stepCount(stopTime, timeStep);
  if (steps > MAX_TRANSIENT_STEPS) {
    return failed([
      createDiagnostic(
        'E_LIMIT_EXCEEDED',
        `This needs ${steps} steps, and the limit is ${MAX_TRANSIENT_STEPS}. Use a longer time step or a shorter stop time.`,
        {
          suggestion: `A step of at least ${stopTime / MAX_TRANSIENT_STEPS} s would fit.`,
        },
      ),
    ]);
  }
  const h = stopTime / steps;
  const jumps = jumpTimes(circuit, stopTime, h);
  if (jumps.tooMany) {
    return failed([
      createDiagnostic(
        'E_LIMIT_EXCEEDED',
        `A source jumps more than ${MAX_TRANSIENT_EDGES} times in ${stopTime} s.`,
        {
          suggestion: 'Use a shorter stop time or a lower source frequency.',
        },
      ),
    ]);
  }
  const edges = jumps.times;
  // Each jump costs the arrival, the restart and the backward Euler steps after it.
  const work = steps + (BACKWARD_EULER_PARTS + 2) * edges.length;
  const unknownCount =
    circuit.nodes.length - 1 + circuit.elements.reduce((sum, e) => sum + branchCount(e), 0);
  if (
    work * unknownCount > MAX_TRANSIENT_STORAGE ||
    work * unknownCount ** 2 > MAX_TRANSIENT_WORK
  ) {
    return failed([
      createDiagnostic(
        'E_LIMIT_EXCEEDED',
        `This circuit (${unknownCount} unknowns) needs too much work for ${steps} steps.`,
        {
          suggestion: 'Use a longer time step or a shorter stop time.',
        },
      ),
    ]);
  }
  const slots = slotsOf(circuit);
  const hasDevices = circuit.elements.some(isNonlinear);

  const start = initialValues(circuit, slots, options.initial);
  if (!start.ok) return failed(start.diagnostics);

  // Run at twice the step first and keep its states, to compare against.
  const coarse: Float64Array[] = [];
  const coarseRun = simulate(circuit, slots, start.values, 2 * h, steps / 2, edges, (s) => {
    coarse.push(s.x.slice());
  });
  if (!coarseRun.ok) return failed(coarseRun.diagnostics);

  const stride = Math.max(1, Math.ceil(steps / (maxPoints - 1)));
  const time: number[] = [];
  const nodeVoltages: Record<NodeId, number[]> = {};
  const elementVoltages: Record<ElementId, number[]> = {};
  const elementCurrents: Record<ElementId, number[]> = {};
  const energies: number[] = [];
  for (const node of circuit.nodes) nodeVoltages[node] = [];
  for (const element of circuit.elements) {
    elementVoltages[element.id] = [];
    elementCurrents[element.id] = [];
    // The current of the second winding of a coupled pair, which `elementCurrents` has no terminal to give: it is kept under `id:2`.
    if (element.type === 'coupled_inductors') elementCurrents[`${element.id}:2`] = [];
  }

  // The elements that touch each node, found once: the current law is checked at every node of every output sample, and
  // looking through every element for every node made that check the larger part of the run (a ladder of 100 sections).
  const incidence = new Map<NodeId, { element: Element; terminal: string }[]>();
  const byId = new Map(circuit.elements.map((e) => [e.id, e]));
  for (const element of circuit.elements) {
    for (const [terminal, at] of Object.entries(element.nodes)) {
      const list = incidence.get(at);
      if (list === undefined) incidence.set(at, [{ element, terminal }]);
      else list.push({ element, terminal });
    }
  }

  let worstKcl = 0;
  let runLargest = 0;
  const candidates: { sum: number; magnitude: number; roundoff: number }[] = [];
  let voltageDiff = 0;
  let currentDiff = 0;
  let voltagePeak = 0;
  let currentPeak = 0;

  const run = simulate(circuit, slots, start.values, h, steps, edges, (sample) => {
    const { system, x, index } = sample;
    // Compare with the coarse run at the steps they share.
    if (index % 2 === 0) {
      const other = coarse[index / 2]!;
      for (let k = 0; k < x.length; k += 1) {
        const isNode = system.unknowns[k]!.kind === 'node';
        const diff = Math.abs(x[k]! - other[k]!);
        if (isNode) voltageDiff = Math.max(voltageDiff, diff);
        else currentDiff = Math.max(currentDiff, diff);
      }
    }
    for (let k = 0; k < x.length; k += 1) {
      if (system.unknowns[k]!.kind === 'node') voltagePeak = Math.max(voltagePeak, Math.abs(x[k]!));
      else currentPeak = Math.max(currentPeak, Math.abs(x[k]!));
    }
    if (index % stride !== 0 && index !== steps) return;

    const voltage = (node: NodeId): Complex => c(valueAt(system, x, node));
    const branch = (key: string): Complex => c(x[system.branchIndex.get(key)!]!);
    const firstTerminal = (element: Element): string => COMPONENT_DEFS[element.type].terminals[0]!;
    const controllerValue = (id: ElementId): Complex => {
      const controller = byId.get(id)!;
      return linearTerminalCurrents(
        controller,
        { branch, voltage, controllerValue: () => ZERO },
        sample.policy,
      )[firstTerminal(controller)]!;
    };
    time.push(sample.time);
    for (const node of circuit.nodes) nodeVoltages[node]!.push(valueAt(system, x, node));
    const currentsByElement = new Map<ElementId, Record<string, Complex>>();
    let largest = 0;
    for (const element of circuit.elements) {
      // A device's currents are those of its own equations at the voltages found, not those of the line that stood for it.
      const currents = isNonlinear(element)
        ? Object.fromEntries(
            Object.entries(deviceCurrents(element, (node) => valueAt(system, x, node))).map(
              ([terminal, value]) => [terminal, c(value)],
            ),
          )
        : linearTerminalCurrents(element, { branch, voltage, controllerValue }, sample.policy);
      currentsByElement.set(element.id, currents);
      for (const value of Object.values(currents)) largest = Math.max(largest, Math.abs(value.re));
      const terminals = COMPONENT_DEFS[element.type].terminals as readonly [
        string,
        string,
        ...string[],
      ];
      elementCurrents[element.id]!.push(currents[terminals[0]]!.re);
      if (element.type === 'coupled_inductors')
        elementCurrents[`${element.id}:2`]!.push(currents['A2']?.re ?? 0);
      elementVoltages[element.id]!.push(
        valueAt(system, x, element.nodes[terminals[0]]!) -
          valueAt(system, x, element.nodes[terminals[1]]!),
      );
    }
    energies.push(storedEnergy(slots, readSlots(slots, system, x)));
    runLargest = Math.max(runLargest, largest);
    const noise = Math.max(NOISE_FLOOR, 1e-12 * largest);
    for (const node of circuit.nodes) {
      if (node === GROUND_NODE) continue;
      let sum = 0;
      let magnitude = 0;
      // A resistor's current is (Va - Vb) / R, and each voltage is only known to a rounding error: where two voltages
      // agree to the last digit, the current is that rounding divided by R (the same allowance the DC solve makes).
      let roundoff = 0;
      for (const { element, terminal } of incidence.get(node) ?? []) {
        const value = currentsByElement.get(element.id)![terminal]?.re ?? 0;
        sum += value;
        magnitude += Math.abs(value);
        if (element.type === 'resistor') {
          roundoff +=
            (16 *
              Number.EPSILON *
              (Math.abs(valueAt(system, x, element.nodes['A']!)) +
                Math.abs(valueAt(system, x, element.nodes['B']!)))) /
            (element.params['resistance'] as number);
        }
      }
      if (hasDevices) {
        // The conductance to ground that the iteration keeps at every node is part of the circuit it solved.
        const leak = conductanceToGround * valueAt(system, x, node);
        sum += leak;
        magnitude += Math.abs(leak);
      }
      if (hasDevices) {
        // A circuit with devices has half-cycles in which almost nothing flows, and the rounding of a few volts on a
        // small resistance is then large against what flows. The scale of the noise is the largest current of the run.
        if (magnitude > 0 && Math.abs(sum) > NOISE_FLOOR)
          candidates.push({ sum: Math.abs(sum), magnitude, roundoff });
        continue;
      }
      const allowance = Math.min(roundoff, TOLERANCE.kcl * largest);
      worstKcl = Math.max(
        worstKcl,
        Math.abs(sum) <= Math.max(noise, allowance) || magnitude === 0
          ? 0
          : Math.abs(sum) / magnitude,
      );
    }
  });
  if (!run.ok) return failed(run.diagnostics);
  for (const { sum, magnitude, roundoff } of candidates) {
    const noise = Math.max(NOISE_FLOOR, 1e-12 * runLargest);
    const allowance = Math.min(roundoff, TOLERANCE.kcl * runLargest);
    if (sum > Math.max(noise, allowance)) worstKcl = Math.max(worstKcl, sum / magnitude);
  }

  // Richardson: for a second-order method the error of the fine run is about a third of the difference.
  const floor = (peak: number): number => Math.max(peak, NOISE_FLOOR);
  const estimatedError = {
    voltage: voltageDiff / 3 / floor(voltagePeak),
    current: currentDiff / 3 / floor(currentPeak),
  };
  const energyScale = Math.max(
    run.energy.magnitude,
    Math.abs(run.energy.start),
    Math.abs(run.energy.end),
  );
  const energyError =
    energyScale === 0
      ? 0
      : Math.abs(run.energy.end - run.energy.start - run.energy.flow) / energyScale;

  const checks: VerificationCheck[] = [
    checkRelative(
      'kcl',
      "Kirchhoff's current law holds at every node, at every output sample",
      worstKcl,
      TOLERANCE.kcl,
    ),
    checkRelative(
      'residual',
      'The matrix equations are satisfied at every step (relative residual)',
      run.maxResidual,
      TOLERANCE.residual,
    ),
    checkRelative(
      'energy',
      'The energy stored in capacitors and inductors equals the energy they took in (trapezoidal rule)',
      energyError,
      TOLERANCE.power,
    ),
    checkRelative(
      'convergence',
      'The step is small enough: estimated integration error relative to the peak value',
      Math.max(estimatedError.voltage, estimatedError.current),
      CONVERGENCE_TOLERANCE,
    ),
  ];
  if (steps < 10) {
    checks[3] = {
      ...checks[3]!,
      passed: false,
      note: 'Fewer than 10 steps: too few to judge the error.',
    };
  }
  const report = makeReport(checks);
  const diagnostics: Diagnostic[] = [];
  if (!report.verified) {
    const failedChecks = report.checks.filter((check) => !check.passed).map((check) => check.label);
    diagnostics.push(
      createDiagnostic(
        'W_ILL_CONDITIONED',
        `The result did not pass verification: ${failedChecks.join('; ')}.`,
        {
          suggestion: 'Use a smaller time step, or treat the values as approximate.',
        },
      ),
    );
  }

  return {
    status: 'ok',
    timeStep: h,
    stopTime,
    steps,
    initial: options.initial,
    time,
    sampleStride: stride,
    restarts: run.restarts,
    nodeVoltages,
    elementVoltages,
    elementCurrents,
    storedEnergy: energies,
    estimatedError,
    verification: report,
    diagnostics,
    engineVersion: ENGINE_VERSION,
  };
}

/** The times at which the sources of the circuit jump, in order, with duplicates (the same instant) merged. */
function jumpTimes(
  circuit: Circuit,
  stopTime: number,
  h: number,
): { times: number[]; tooMany: boolean } {
  const all: number[] = [];
  for (const element of circuit.elements) {
    if (element.type !== 'ac_voltage' && element.type !== 'ac_current') continue;
    const edges = waveformEdges(waveformOf(element.params), stopTime, MAX_TRANSIENT_EDGES);
    for (const t of edges) all.push(t);
    if (all.length > MAX_TRANSIENT_EDGES) return { times: [], tooMany: true };
  }
  all.sort((a, b) => a - b);
  const times: number[] = [];
  for (const t of all) {
    const last = times[times.length - 1];
    if (last === undefined || t - last > h * 1e-6) times.push(t);
  }
  return { times, tooMany: false };
}

function branchCount(element: Element): number {
  if (isNonlinear(element)) return 0;
  switch (element.type) {
    case 'coupled_inductors':
      return 2;
    case 'switch':
      return element.params['closed'] === true ? 1 : 0;
    case 'resistor':
    case 'dc_current':
    case 'ac_current':
    case 'vccs':
    case 'cccs':
      return 0;
    default:
      return 1;
  }
}

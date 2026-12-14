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
import { checkAcStructure } from '../structure/ac.ts';
import { NOISE_FLOOR, TOLERANCE, checkRelative, makeReport } from '../verify/report.ts';
import type { VerificationCheck, VerificationReport } from '../verify/report.ts';
import { ENGINE_VERSION } from '../version.ts';
import { solveDC } from './dc.ts';

/** Largest number of time steps in one simulation. */
export const MAX_TRANSIENT_STEPS = 200_000;
/** Largest `steps x unknowns`, which bounds the memory the convergence check needs. */
export const MAX_TRANSIENT_STORAGE = 10_000_000;
/** Largest `steps x unknowns^2`, which bounds the run time. */
export const MAX_TRANSIENT_WORK = 4e9;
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
  nodeVoltages: Record<NodeId, number[]>;
  /** Voltage across the first two terminals of each element, `V(first) - V(second)`. */
  elementVoltages: Record<ElementId, number[]>;
  /** Current into the first terminal of each element. */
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

const DEG = Math.PI / 180;

/** Value of an independent source at time t: its DC value, or offset plus A cos(2π f t + φ). */
export function sourceAt(element: Element, time: number): number {
  switch (element.type) {
    case 'dc_voltage':
      return element.params['voltage'] as number;
    case 'dc_current':
      return element.params['current'] as number;
    case 'ac_voltage':
    case 'ac_current': {
      const offset = (element.params['dcOffset'] as number | undefined) ?? 0;
      const amplitude = element.params['amplitude'] as number;
      const frequency = element.params['frequency'] as number;
      const phase = (element.params['phase'] as number | undefined) ?? 0;
      return offset + amplitude * Math.cos(2 * Math.PI * frequency * time + phase * DEG);
    }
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
    voltageSource: (element) => c(sourceAt(element, time)),
    currentSource: (element) => c(sourceAt(element, time)),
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
  /** Stored energy at t = 0 and at the end, and the energy the reactive parts took in between. */
  energy: { start: number; end: number; flow: number; magnitude: number };
}

/**
 * Integrate from t = 0 for `steps` steps of size `h` by the trapezoidal rule, which is second order and
 * does not damp. It starts from the state just after t = 0 (capacitor currents and inductor voltages
 * included), found by solving with capacitor voltages and inductor currents held at their initial values,
 * so a source switched on at t = 0 does not make the first step inconsistent. The matrix is the same for
 * every step, so it is factored once; each step assembles only to get its right-hand side and to check
 * its residual.
 */
function simulate(
  circuit: Circuit,
  slots: readonly Slot[],
  initial: ReadonlyMap<string, SlotValue>,
  h: number,
  steps: number,
  onSample: (sample: Sample) => void,
): RunSummary | { ok: false; diagnostics: Diagnostic[] } {
  const singular = (
    system: LinearSystem,
    column: number,
  ): { ok: false; diagnostics: Diagnostic[] } => ({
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

  // t = 0: capacitor voltages and inductor currents fixed, everything else follows.
  const initMode: StepMode = { kind: 'init', initial };
  let policy = transientPolicy(initMode, 0, new Map());
  let system = assembleLinear(circuit, policy);
  const n = system.size;
  const solveWith = (
    factorization: Factorization | undefined,
    sys: LinearSystem,
  ): { x: Float64Array; residual: number } => {
    if (factorization === undefined) return { x: new Float64Array(0), residual: 0 };
    const solved = solveRefined(factorization, sys.matrix.re, sys.b.re);
    return { x: solved.x, residual: solved.relativeResidual };
  };
  let initFactorization: Factorization | undefined;
  let exact = true;
  if (n > 0) {
    const factored = factorize(system.matrix.re, n);
    if (factored.ok) initFactorization = factored.factorization;
    else exact = false;
  }
  let x: Float64Array;
  let residual: number;
  if (exact) {
    ({ x, residual } = solveWith(initFactorization, system));
  } else {
    // The state at t = 0 is not unique: for example a capacitor sits directly across a voltage source,
    // so its current at t = 0 is not determined by the voltages alone. Take one backward Euler step of
    // a millionth of the time step instead. It is consistent when the initial values are, and the check
    // below rejects them when they are not.
    const epsilon = h * 1e-6;
    policy = transientPolicy({ kind: 'be', h: epsilon }, epsilon, initial);
    system = assembleLinear(circuit, policy);
    const factored = factorize(system.matrix.re, n);
    if (!factored.ok) return singular(system, factored.column);
    ({ x, residual } = solveWith(factored.factorization, system));
    const conflict = initialConflict(slots, system, x, initial);
    if (conflict !== undefined) return { ok: false, diagnostics: [conflict] };
  }
  let maxResidual = residual;
  if (!x.every(Number.isFinite)) {
    return {
      ok: false,
      diagnostics: [
        createDiagnostic(
          'E_ZERO_DETERMINANT',
          'The initial state contains values that are not finite numbers.',
        ),
      ],
    };
  }
  onSample({ index: 0, time: 0, system, x, policy });
  let state = readSlots(slots, system, x);

  let factor: Factorization | undefined;
  let previousEnergy = storedEnergy(slots, state);
  const energyStart = previousEnergy;
  let flow = 0;
  let magnitude = 0;

  for (let step = 1; step <= steps; step += 1) {
    const time = step * h;
    const mode: StepMode = { kind: 'tr', h };
    policy = transientPolicy(mode, time, state);
    system = assembleLinear(circuit, policy);
    if (n > 0 && factor === undefined) {
      const f = factorize(system.matrix.re, n);
      if (!f.ok) return singular(system, f.column);
      factor = f.factorization;
    }
    ({ x, residual } = solveWith(factor, system));
    maxResidual = Math.max(maxResidual, residual);
    if (!x.every(Number.isFinite)) {
      return {
        ok: false,
        diagnostics: [
          createDiagnostic(
            'E_ZERO_DETERMINANT',
            `The solution stopped being finite at t = ${time} s.`,
            {
              suggestion:
                'Reduce the time step, or check the circuit for a source driving a resonance with no loss.',
            },
          ),
        ],
      };
    }
    const next = readSlots(slots, system, x);
    const energy = storedEnergy(slots, next);
    // For the trapezoidal rule the energy a part takes in a step is exactly h * mean(v) * mean(i).
    let taken = 0;
    for (const slot of slots) {
      const before = state.get(slot.key)!;
      const after = next.get(slot.key)!;
      taken += h * ((before.v + after.v) / 2) * ((before.i + after.i) / 2);
    }
    flow += taken;
    magnitude += Math.abs(taken);
    previousEnergy = energy;
    state = next;
    onSample({ index: step, time, system, x, policy });
  }
  return {
    ok: true,
    maxResidual,
    energy: { start: energyStart, end: previousEnergy, flow, magnitude },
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
): Diagnostic | undefined {
  const values = readSlots(slots, system, x);
  let voltageScale = NOISE_FLOOR;
  let currentScale = NOISE_FLOOR;
  for (let k = 0; k < x.length; k += 1) {
    if (system.unknowns[k]!.kind === 'node') voltageScale = Math.max(voltageScale, Math.abs(x[k]!));
    else currentScale = Math.max(currentScale, Math.abs(x[k]!));
  }
  for (const slot of slots) {
    const start = initial.get(slot.key)!;
    const now = values.get(slot.key)!;
    const isVoltage = slot.kind === 'capacitor';
    const moved = isVoltage
      ? Math.abs(now.v - start.v) / voltageScale
      : Math.abs(now.i - start.i) / currentScale;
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

/** Initial values of the reactive parts for the chosen mode, or the reason there are none. */
function initialValues(
  circuit: Circuit,
  slots: readonly Slot[],
  mode: InitialConditions,
): { ok: true; values: Map<string, SlotValue> } | { ok: false; diagnostics: Diagnostic[] } {
  const values = new Map<string, SlotValue>();
  if (mode === 'dc') {
    const dc = solveDC(circuit);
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
 * Time-domain analysis by trapezoidal integration of the companion models.
 *
 * The step is adjusted slightly so that `stopTime` is reached after an even number of equal steps.
 * The result is verified by: Kirchhoff's current law on the output samples, the linear-system residual
 * at every step, the energy the reactive parts take in (which the trapezoidal rule reproduces exactly),
 * and an error estimate from a second run at twice the step. A run whose estimated error exceeds
 * 0.1% of the peak value is reported as not verified, with the step that is too coarse as the likely cause.
 */
export function solveTransient(circuit: Circuit, options: TransientOptions): TransientResult {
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

  const structural = checkAcStructure(circuit);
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
  const unknownCount =
    circuit.nodes.length - 1 + circuit.elements.reduce((sum, e) => sum + branchCount(e), 0);
  if (
    steps * unknownCount > MAX_TRANSIENT_STORAGE ||
    steps * unknownCount ** 2 > MAX_TRANSIENT_WORK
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
  const h = stopTime / steps;
  const slots = slotsOf(circuit);

  const start = initialValues(circuit, slots, options.initial);
  if (!start.ok) return failed(start.diagnostics);

  // Run at twice the step first and keep its states, to compare against.
  const coarse: Float64Array[] = [];
  const coarseRun = simulate(circuit, slots, start.values, 2 * h, steps / 2, (s) => {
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
  }

  let worstKcl = 0;
  let voltageDiff = 0;
  let currentDiff = 0;
  let voltagePeak = 0;
  let currentPeak = 0;

  const run = simulate(circuit, slots, start.values, h, steps, (sample) => {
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
    const byId = new Map(circuit.elements.map((e) => [e.id, e]));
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
      const currents = linearTerminalCurrents(
        element,
        { branch, voltage, controllerValue },
        sample.policy,
      );
      currentsByElement.set(element.id, currents);
      for (const value of Object.values(currents)) largest = Math.max(largest, Math.abs(value.re));
      const terminals = COMPONENT_DEFS[element.type].terminals as readonly [
        string,
        string,
        ...string[],
      ];
      elementCurrents[element.id]!.push(currents[terminals[0]]!.re);
      elementVoltages[element.id]!.push(
        valueAt(system, x, element.nodes[terminals[0]]!) -
          valueAt(system, x, element.nodes[terminals[1]]!),
      );
    }
    energies.push(storedEnergy(slots, readSlots(slots, system, x)));
    const noise = Math.max(NOISE_FLOOR, 1e-12 * largest);
    for (const node of circuit.nodes) {
      if (node === GROUND_NODE) continue;
      let sum = 0;
      let magnitude = 0;
      for (const element of circuit.elements) {
        for (const [terminal, at] of Object.entries(element.nodes)) {
          if (at !== node) continue;
          const value = currentsByElement.get(element.id)![terminal]?.re ?? 0;
          sum += value;
          magnitude += Math.abs(value);
        }
      }
      worstKcl = Math.max(
        worstKcl,
        Math.abs(sum) <= noise || magnitude === 0 ? 0 : Math.abs(sum) / magnitude,
      );
    }
  });
  if (!run.ok) return failed(run.diagnostics);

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

function branchCount(element: Element): number {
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

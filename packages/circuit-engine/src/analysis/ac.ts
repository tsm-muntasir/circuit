import { GROUND_NODE } from '../compile/circuit.ts';
import type { Circuit, Element, ElementId, NodeId } from '../compile/circuit.ts';
import { ZERO, abs, add, conj, div, fromPolar, mul, scale, sub } from '../complex/complex.ts';
import type { Complex } from '../complex/complex.ts';
import { createDiagnostic } from '../diagnostics/diagnostics.ts';
import type { Diagnostic } from '../diagnostics/diagnostics.ts';
import {
  complexConditionEstimate,
  factorizeComplex,
  solveComplexRefined,
} from '../linalg/index.ts';
import { unknownName } from '../mna/assemble.ts';
import { assembleLinear, linearTerminalCurrents } from '../mna/linear.ts';
import type { LinearSystem, ReactivePolicy } from '../mna/linear.ts';
import { COMPONENT_DEFS } from '../model/elements.ts';
import { checkAcStructure, checkSinusoidalSources } from '../structure/ac.ts';
import { isNonlinear } from '../nonlinear/devices.ts';
import { smallSignalCircuit } from '../nonlinear/smallSignal.ts';
import { NOISE_FLOOR, TOLERANCE, checkRelative, makeReport } from '../verify/report.ts';
import type { VerificationCheck } from '../verify/report.ts';
import { ENGINE_VERSION } from '../version.ts';
import type { ACElementResult, ACOptions, ACResult, ACSolved, PhasorPower } from './acTypes.ts';

const DEG = Math.PI / 180;

export function isAcSource(element: Element): boolean {
  return element.type === 'ac_voltage' || element.type === 'ac_current';
}

/** Peak phasor of an AC source: amplitude at the given phase. DC sources are not AC sources and give zero. */
export function acSourcePhasor(element: Element): Complex {
  if (!isAcSource(element)) return ZERO;
  const amplitude = element.params['amplitude'] as number;
  const phase = (element.params['phase'] as number | undefined) ?? 0;
  return fromPolar(amplitude, phase * DEG);
}

/**
 * Reactive parts in the frequency domain: a capacitor passes I = jωC V, an inductor has V = jωL I,
 * and coupled inductors have V1 = jω(L1 I1 + M I2), V2 = jω(M I1 + L2 I2) with M = k √(L1 L2).
 * Independent DC sources are zero (a short or an open circuit), which is superposition applied to a
 * linear circuit. `phasorOf` supplies the phasor of each AC source, so a sweep can switch some off.
 */
export function acPolicy(
  omega: number,
  phasorOf: (element: Element) => Complex = acSourcePhasor,
): ReactivePolicy {
  const num = (element: Element, key: string): number => element.params[key] as number;
  return {
    capacitor: (element) => ({
      v: { re: 0, im: -omega * num(element, 'capacitance') },
      i: { re: 1, im: 0 },
      rhs: ZERO,
    }),
    inductor: (element) => ({
      v: { re: 1, im: 0 },
      i: { re: 0, im: -omega * num(element, 'inductance') },
      rhs: ZERO,
    }),
    coupled: (element) => {
      const l1 = num(element, 'inductance1');
      const l2 = num(element, 'inductance2');
      const m = num(element, 'coupling') * Math.sqrt(l1 * l2);
      const one = { re: 1, im: 0 };
      return [
        { v: one, self: { re: 0, im: -omega * l1 }, mutual: { re: 0, im: -omega * m }, rhs: ZERO },
        { v: one, self: { re: 0, im: -omega * l2 }, mutual: { re: 0, im: -omega * m }, rhs: ZERO },
      ];
    },
    voltageSource: (element) => phasorOf(element),
    currentSource: (element) => phasorOf(element),
  };
}

function failed(diagnostics: Diagnostic[]): ACResult {
  return { status: 'failed', diagnostics, engineVersion: ENGINE_VERSION };
}

/** The frequency to analyse at, or the diagnostics explaining why there is none. */
export function resolveFrequency(
  circuit: Circuit,
  requested: number | undefined,
): { ok: true; frequencyHz: number } | { ok: false; diagnostics: Diagnostic[] } {
  if (requested !== undefined && !(Number.isFinite(requested) && requested > 0)) {
    return {
      ok: false,
      diagnostics: [
        createDiagnostic(
          'E_INVALID_VALUE',
          'The analysis frequency must be a positive number of hertz.',
        ),
      ],
    };
  }
  const sources = circuit.elements.filter(isAcSource);
  const frequencies = sources.map((s) => s.params['frequency'] as number);
  const reference = requested ?? frequencies[0];
  if (reference === undefined) {
    return {
      ok: false,
      diagnostics: [
        createDiagnostic(
          'E_INVALID_VALUE',
          'There is no AC source, and no analysis frequency was given.',
          {
            suggestion: 'Add an AC voltage or current source, or give a frequency.',
          },
        ),
      ],
    };
  }
  const mismatched = sources.filter(
    (s) => Math.abs((s.params['frequency'] as number) - reference) > 1e-9 * reference,
  );
  if (mismatched.length > 0) {
    const list = mismatched
      .map((s) => `${s.id} (${s.params['frequency'] as number} Hz)`)
      .join(', ');
    return {
      ok: false,
      diagnostics: [
        createDiagnostic(
          'E_MIXED_FREQUENCY',
          `A phasor analysis works at one frequency (${reference} Hz), but ${list} ${mismatched.length === 1 ? 'is' : 'are'} at another. Phasors of different frequencies cannot be added.`,
          {
            elementIds: mismatched.map((s) => s.id),
            suggestion:
              'Give every AC source the same frequency, or analyse each frequency separately and add the time-domain results.',
          },
        ),
      ],
    };
  }
  return { ok: true, frequencyHz: reference };
}

/** A solved linear system: the unknown phasors and how well they satisfy the equations. */
export interface RawAcSolution {
  system: LinearSystem;
  x: { re: Float64Array; im: Float64Array };
  relativeResidual: number;
  condition: { value: number; exact: boolean };
}

/** Assemble and solve at one angular frequency. A singular system is reported by the unknown that is undetermined. */
export function solveAcSystem(
  circuit: Circuit,
  policy: ReactivePolicy,
): { ok: true; solution: RawAcSolution } | { ok: false; diagnostics: Diagnostic[] } {
  const system = assembleLinear(circuit, policy);
  if (system.size === 0) {
    return {
      ok: true,
      solution: {
        system,
        x: { re: new Float64Array(0), im: new Float64Array(0) },
        relativeResidual: 0,
        condition: { value: 1, exact: true },
      },
    };
  }
  const factored = factorizeComplex(system.matrix);
  if (!factored.ok) {
    const unknown = unknownName(system.unknowns[factored.column]!);
    return {
      ok: false,
      diagnostics: [
        createDiagnostic(
          'E_ZERO_DETERMINANT',
          `The equations cannot be solved: ${unknown} is not determined by the rest of the circuit.`,
          {
            suggestion:
              'Look for a part with no feedback path (an op-amp without feedback), a node that nothing fixes, or sources that contradict each other.',
          },
        ),
      ],
    };
  }
  const solved = solveComplexRefined(factored.factorization, system.b);
  const finite = solved.x.re.every(Number.isFinite) && solved.x.im.every(Number.isFinite);
  if (!finite) {
    return {
      ok: false,
      diagnostics: [
        createDiagnostic(
          'E_ZERO_DETERMINANT',
          'The solution contains values that are not finite numbers.',
        ),
      ],
    };
  }
  return {
    ok: true,
    solution: {
      system,
      x: solved.x,
      relativeResidual: solved.relativeResidual,
      condition: complexConditionEstimate(factored.factorization),
    },
  };
}

interface BuiltResults {
  nodeVoltages: Record<NodeId, Complex>;
  elements: Record<ElementId, ACElementResult>;
  totals: ACSolved['totals'];
}

function powerOf(
  voltages: Record<string, Complex>,
  currents: Record<string, Complex>,
): PhasorPower {
  let s: Complex = ZERO;
  for (const terminal of Object.keys(voltages)) {
    const i = currents[terminal];
    if (i === undefined) continue;
    s = add(s, scale(mul(voltages[terminal]!, conj(i)), 0.5));
  }
  const apparent = abs(s);
  return {
    complex: s,
    active: s.re,
    reactive: s.im,
    apparent,
    powerFactor: apparent === 0 ? null : Math.abs(s.re) / apparent,
  };
}

/** Turn a solved system into per-element phasors and powers. */
export function buildAcResults(
  circuit: Circuit,
  solution: RawAcSolution,
  policy: ReactivePolicy,
): BuiltResults {
  const { system, x } = solution;
  const nodeVoltages: Record<NodeId, Complex> = { [GROUND_NODE]: ZERO };
  for (const [node, index] of system.nodeIndex) {
    nodeVoltages[node] = { re: x.re[index]!, im: x.im[index]! };
  }
  const voltage = (node: NodeId): Complex => nodeVoltages[node]!;
  const branch = (key: string): Complex => {
    const index = system.branchIndex.get(key)!;
    return { re: x.re[index]!, im: x.im[index]! };
  };
  const byId = new Map(circuit.elements.map((e) => [e.id, e]));
  const firstTerminal = (element: Element): string => COMPONENT_DEFS[element.type].terminals[0]!;
  const controllerValue = (id: ElementId): Complex => {
    const controller = byId.get(id)!;
    const currents = linearTerminalCurrents(
      controller,
      { branch, voltage, controllerValue: () => ZERO },
      policy,
    );
    return currents[firstTerminal(controller)]!;
  };

  const elements: Record<ElementId, ACElementResult> = {};
  const totals = {
    activeDelivered: 0,
    activeAbsorbed: 0,
    reactiveAbsorbed: 0,
    reactiveSupplied: 0,
  };
  for (const element of circuit.elements) {
    const currents = linearTerminalCurrents(element, { branch, voltage, controllerValue }, policy);
    const voltages: Record<string, Complex> = {};
    for (const terminal of Object.keys(element.nodes))
      voltages[terminal] = voltage(element.nodes[terminal]!);
    const [first, second] = COMPONENT_DEFS[element.type].terminals as readonly [
      string,
      string,
      ...string[],
    ];
    const power = powerOf(voltages, currents);
    elements[element.id] = {
      id: element.id,
      type: element.type,
      terminalVoltages: voltages,
      terminalCurrents: currents,
      voltage: sub(voltages[first]!, voltages[second]!),
      current: currents[first]!,
      power,
    };
    if (power.active < 0) totals.activeDelivered -= power.active;
    else totals.activeAbsorbed += power.active;
    if (power.reactive < 0) totals.reactiveSupplied -= power.reactive;
    else totals.reactiveAbsorbed += power.reactive;
  }
  return { nodeVoltages, elements, totals };
}

/**
 * Phasor (sinusoidal steady-state) analysis at one frequency.
 *
 * Every voltage and current is a peak phasor. The result carries its own verification: complex KCL
 * at every node, each element's defining relation recomputed from the solved phasors (for example
 * V = jωL·I for an inductor), conservation of complex power, the residual, and the condition number.
 * `verification.verified` is true only if all of them pass.
 */
export function solveAC(circuit: Circuit, options: ACOptions = {}): ACResult {
  // A circuit with devices is solved for the small signal about its operating point (docs/SIMULATION_ENGINE.md 4.3).
  if (circuit.elements.some(isNonlinear)) {
    const linear = smallSignalCircuit(circuit);
    if (!linear.ok) return failed(linear.diagnostics);
    return solveAC(linear.circuit, options);
  }
  const structural = [...checkAcStructure(circuit), ...checkSinusoidalSources(circuit)];
  if (structural.length > 0) return failed(structural);

  const frequency = resolveFrequency(circuit, options.frequencyHz);
  if (!frequency.ok) return failed(frequency.diagnostics);
  const omega = 2 * Math.PI * frequency.frequencyHz;

  const policy = acPolicy(omega);
  const solved = solveAcSystem(circuit, policy);
  if (!solved.ok) return failed(solved.diagnostics);

  const built = buildAcResults(circuit, solved.solution, policy);
  const report = makeReport(
    verifyAc(
      circuit,
      built,
      omega,
      policy,
      solved.solution.relativeResidual,
      solved.solution.condition.value,
    ),
  );
  const diagnostics: Diagnostic[] = [];
  if (!report.verified) {
    const failedChecks = report.checks.filter((c) => !c.passed).map((c) => c.label);
    diagnostics.push(
      createDiagnostic(
        'W_ILL_CONDITIONED',
        `The result did not pass verification: ${failedChecks.join('; ')}. This usually means the circuit mixes very large and very small values, or the frequency is very close to a resonance.`,
        { suggestion: 'Treat the values as approximate, or rescale the circuit.' },
      ),
    );
  }
  return {
    status: 'ok',
    frequencyHz: frequency.frequencyHz,
    omega,
    nodeVoltages: built.nodeVoltages,
    elements: built.elements,
    totals: built.totals,
    verification: report,
    condition: solved.solution.condition,
    diagnostics,
    engineVersion: ENGINE_VERSION,
  };
}

/**
 * The checks of an AC result. Each recomputes something from the answer instead of trusting the solve:
 * the relations are evaluated on the solved phasors, not on the matrix that produced them.
 */
export function verifyAc(
  circuit: Circuit,
  built: BuiltResults,
  omega: number,
  policy: ReactivePolicy,
  relativeResidual: number,
  condition: number,
): VerificationCheck[] {
  const { elements, nodeVoltages } = built;
  const checks: VerificationCheck[] = [];

  let largestCurrent = 0;
  for (const r of Object.values(elements)) {
    for (const current of Object.values(r.terminalCurrents))
      largestCurrent = Math.max(largestCurrent, abs(current));
  }
  const currentScale = Math.max(NOISE_FLOOR, largestCurrent);
  const voltageScale = Math.max(NOISE_FLOOR, ...Object.values(nodeVoltages).map(abs));

  // 1. Kirchhoff's current law with complex currents, at every node but ground.
  const noise = Math.max(NOISE_FLOOR, 1e-12 * largestCurrent);
  let worstKcl = 0;
  for (const node of circuit.nodes) {
    if (node === GROUND_NODE) continue;
    let sum: Complex = ZERO;
    let magnitude = 0;
    for (const element of circuit.elements) {
      for (const [terminal, at] of Object.entries(element.nodes)) {
        if (at !== node) continue;
        const current = elements[element.id]!.terminalCurrents[terminal] ?? ZERO;
        sum = add(sum, current);
        magnitude += abs(current);
      }
    }
    const relative = abs(sum) <= noise || magnitude === 0 ? 0 : abs(sum) / magnitude;
    worstKcl = Math.max(worstKcl, relative);
  }
  checks.push(
    checkRelative(
      'kcl',
      "Kirchhoff's current law holds at every node (complex currents)",
      worstKcl,
      TOLERANCE.kcl,
    ),
  );

  // 2. Every element satisfies its defining relation, evaluated on the solved phasors.
  let worstVoltage = 0;
  let worstCurrent = 0;
  const jw = (z: Complex): Complex => ({ re: -omega * z.im, im: omega * z.re });
  const volt = (actual: Complex, defined: Complex): void => {
    worstVoltage = Math.max(worstVoltage, abs(sub(actual, defined)) / voltageScale);
  };
  const amp = (actual: Complex, defined: Complex): void => {
    worstCurrent = Math.max(worstCurrent, abs(sub(actual, defined)) / currentScale);
  };
  for (const element of circuit.elements) {
    const r = elements[element.id]!;
    const v = (terminal: string): Complex => r.terminalVoltages[terminal]!;
    const i = (terminal: string): Complex => r.terminalCurrents[terminal]!;
    const num = (key: string): number => element.params[key] as number;
    switch (element.type) {
      case 'resistor':
        amp(i('A'), scale(sub(v('A'), v('B')), 1 / num('resistance')));
        break;
      case 'capacitor':
        amp(i('A'), scale(jw(sub(v('A'), v('B'))), num('capacitance')));
        break;
      case 'inductor':
        volt(sub(v('A'), v('B')), scale(jw(i('A')), num('inductance')));
        break;
      case 'dc_voltage':
      case 'ac_voltage':
        volt(sub(v('P'), v('N')), policy.voltageSource(element));
        break;
      case 'dc_current':
      case 'ac_current':
        amp(i('A'), policy.currentSource(element));
        break;
      case 'short':
        volt(sub(v('A'), v('B')), ZERO);
        break;
      case 'switch':
        if (element.params['closed'] === true) volt(sub(v('A'), v('B')), ZERO);
        else amp(i('A'), ZERO);
        break;
      case 'coupled_inductors': {
        const m = num('coupling') * Math.sqrt(num('inductance1') * num('inductance2'));
        const flux1 = add(scale(i('A1'), num('inductance1')), scale(i('A2'), m));
        const flux2 = add(scale(i('A1'), m), scale(i('A2'), num('inductance2')));
        volt(sub(v('A1'), v('B1')), jw(flux1));
        volt(sub(v('A2'), v('B2')), jw(flux2));
        break;
      }
      case 'transformer_ideal': {
        const n = num('turnsRatio');
        volt(sub(v('P1'), v('P2')), scale(sub(v('S1'), v('S2')), n));
        amp(add(scale(i('P1'), n), i('S1')), ZERO);
        break;
      }
      case 'vcvs':
        volt(sub(v('P'), v('N')), scale(sub(v('CP'), v('CN')), num('gain')));
        break;
      case 'vccs':
        amp(i('P'), scale(sub(v('CP'), v('CN')), num('transconductance')));
        break;
      case 'ccvs':
        volt(
          sub(v('P'), v('N')),
          scale(elements[element.control!.elementId]!.current, num('transresistance')),
        );
        break;
      case 'cccs':
        amp(i('A'), scale(elements[element.control!.elementId]!.current, num('gain')));
        break;
      case 'amplifier_ideal':
        volt(v('OUT'), scale(v('IN'), num('gain')));
        break;
      case 'opamp_ideal':
        volt(sub(v('INP'), v('INN')), ZERO);
        break;
      default:
        break;
    }
  }
  checks.push(
    checkRelative(
      'constraints',
      "Every part satisfies its own law (Ohm's law, V = jωL·I, I = jωC·V, source values, coupling)",
      Math.max(worstVoltage, worstCurrent),
      TOLERANCE.constraint,
    ),
  );

  // 3. Complex power is conserved: the sum of S over all elements is zero, real and imaginary parts.
  let net: Complex = ZERO;
  let magnitude = 0;
  for (const r of Object.values(elements)) {
    net = add(net, r.power.complex);
    magnitude += r.power.apparent;
  }
  checks.push(
    checkRelative(
      'power',
      'Complex power is conserved: average and reactive power each balance',
      magnitude === 0 ? 0 : abs(net) / magnitude,
      TOLERANCE.power,
    ),
  );

  checks.push(
    checkRelative(
      'residual',
      'The matrix equations are satisfied (relative residual)',
      relativeResidual,
      TOLERANCE.residual,
    ),
  );
  checks.push(
    checkRelative(
      'condition',
      'The system is well conditioned (scaled condition number)',
      condition,
      TOLERANCE.condition,
    ),
  );
  return checks;
}

/** `V(p) - V(n)` for an AC result, with ground as the default negative node. */
export function voltageBetween(
  result: ACSolved,
  positive: NodeId,
  negative: NodeId = GROUND_NODE,
): Complex | undefined {
  const p = result.nodeVoltages[positive];
  const n = result.nodeVoltages[negative];
  return p === undefined || n === undefined ? undefined : sub(p, n);
}

/** Ratio of two phasors, `numerator / denominator`. */
export function phasorRatio(numerator: Complex, denominator: Complex): Complex {
  return div(numerator, denominator);
}

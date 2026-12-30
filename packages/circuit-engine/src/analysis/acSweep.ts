import type { Circuit, Element, ElementId, NodeId } from '../compile/circuit.ts';
import { GROUND_NODE } from '../compile/circuit.ts';
import { abs, arg, div, sub } from '../complex/complex.ts';
import type { Complex } from '../complex/complex.ts';
import { createDiagnostic } from '../diagnostics/diagnostics.ts';
import type { Diagnostic } from '../diagnostics/diagnostics.ts';
import { isNonlinear } from '../nonlinear/devices.ts';
import { smallSignalCircuit } from '../nonlinear/smallSignal.ts';
import { checkAcStructure, checkSinusoidalSources } from '../structure/ac.ts';
import { makeReport } from '../verify/report.ts';
import type { VerificationCheck, VerificationReport } from '../verify/report.ts';
import { ENGINE_VERSION } from '../version.ts';
import {
  acPolicy,
  acSourcePhasor,
  buildAcResults,
  isAcSource,
  solveAcSystem,
  verifyAc,
} from './ac.ts';

/** Largest number of frequency points in one sweep. */
export const MAX_SWEEP_POINTS = 2000;

export type SweepOutput =
  | { kind: 'voltage'; positive: NodeId; negative?: NodeId }
  | { kind: 'current'; elementId: ElementId };

export interface ACSweepOptions {
  /** The AC source the response is measured against. The other AC sources are switched off. */
  input: ElementId;
  output: SweepOutput;
  startHz: number;
  stopHz: number;
  points: number;
  spacing: 'log' | 'linear';
}

export interface SweepPoint {
  frequencyHz: number;
  omega: number;
  /** Output phasor divided by the input source's phasor. */
  transfer: Complex;
  /** |H|. */
  magnitude: number;
  /** 20 log10 |H|. Negative infinity when the output is exactly zero. */
  magnitudeDb: number;
  /** Phase of H in degrees, in (-180, 180]. */
  phaseDeg: number;
  /** Phase with the 360 degree jumps removed, so a plot is continuous. */
  phaseUnwrappedDeg: number;
}

export interface SweepCutoff {
  frequencyHz: number;
  /** Whether the response is falling or rising through the level. */
  direction: 'falling' | 'rising';
}

export interface ACSweepSolved {
  status: 'ok';
  input: ElementId;
  output: SweepOutput;
  /** Units of H: output unit over input unit, for example `V/V` or `V/A`. */
  transferUnit: string;
  points: SweepPoint[];
  /** The largest |H|, found by refining around the best sampled frequency. It need not be one of `points`. */
  peak: SweepPoint;
  /** Largest |H| divided by √2 (the -3.01 dB level), and where the response crosses it. */
  halfPowerLevel: number;
  cutoffs: SweepCutoff[];
  /** Distance between a rising and the next falling half-power crossing, for a band-pass response. */
  bandwidthHz: number | null;
  /** AC sources other than the input, which were switched off for the sweep. */
  deactivated: ElementId[];
  /** The worst error of each check over every frequency computed, cutoff refinements included. */
  verification: VerificationReport;
  diagnostics: Diagnostic[];
  engineVersion: string;
}

export interface ACSweepFailed {
  status: 'failed';
  diagnostics: Diagnostic[];
  engineVersion: string;
}

export type ACSweepResult = ACSweepSolved | ACSweepFailed;

function failed(diagnostics: Diagnostic[]): ACSweepResult {
  return { status: 'failed', diagnostics, engineVersion: ENGINE_VERSION };
}

function invalid(message: string): ACSweepResult {
  return failed([createDiagnostic('E_INVALID_VALUE', message)]);
}

/**
 * Remove the 360 degree jumps from a list of phases in degrees, so a plot is continuous: whenever
 * consecutive phases differ by more than 180 degrees, the later ones are shifted by a whole turn.
 */
export function unwrapPhases(phasesDeg: readonly number[]): number[] {
  const out: number[] = [];
  let offset = 0;
  for (const [index, phase] of phasesDeg.entries()) {
    if (index > 0) {
      const jump = phase - phasesDeg[index - 1]!;
      if (jump > 180) offset -= 360;
      else if (jump < -180) offset += 360;
    }
    out.push(phase + offset);
  }
  return out;
}

export function sweepFrequencies(options: ACSweepOptions): number[] {
  const { startHz, stopHz, points, spacing } = options;
  if (points === 1) return [startHz];
  return Array.from({ length: points }, (_, i) => {
    const t = i / (points - 1);
    return spacing === 'log' ? startHz * (stopHz / startHz) ** t : startHz + (stopHz - startHz) * t;
  });
}

function unitOf(kind: 'voltage' | 'current'): string {
  return kind === 'voltage' ? 'V' : 'A';
}

/**
 * Frequency response: the output phasor divided by one AC source's phasor, at each frequency.
 *
 * Every frequency is a complete phasor solve with all the checks of `solveAC`; the verification
 * reports the worst error of each check over all of them. A frequency at which the circuit cannot
 * be solved (for example the resonance of a lossless LC pair) is reported and makes the sweep
 * unverified; it is not skipped silently.
 */
export function solveACSweep(circuit: Circuit, options: ACSweepOptions): ACSweepResult {
  const { startHz, stopHz, points } = options;
  if (!(Number.isFinite(startHz) && startHz > 0))
    return invalid('The start frequency must be a positive number of hertz.');
  if (!(Number.isFinite(stopHz) && stopHz >= startHz))
    return invalid('The stop frequency must not be below the start frequency.');
  if (!Number.isInteger(points) || points < 1)
    return invalid('The number of points must be a whole number of at least 1.');
  if (points > MAX_SWEEP_POINTS) {
    return failed([
      createDiagnostic(
        'E_LIMIT_EXCEEDED',
        `A sweep may have at most ${MAX_SWEEP_POINTS} points (${points} requested).`,
      ),
    ]);
  }
  if (points > 1 && stopHz === startHz)
    return invalid('A sweep with several points needs a stop frequency above the start frequency.');

  // A circuit with devices is swept for the small signal about its operating point (docs/SIMULATION_ENGINE.md 4.3).
  if (circuit.elements.some(isNonlinear)) {
    const linear = smallSignalCircuit(circuit);
    if (!linear.ok) return failed(linear.diagnostics);
    return solveACSweep(linear.circuit, options);
  }
  const structural = [...checkAcStructure(circuit), ...checkSinusoidalSources(circuit)];
  if (structural.length > 0) return failed(structural);

  const input = circuit.elements.find((e) => e.id === options.input);
  if (input === undefined || !isAcSource(input)) {
    return invalid(
      `The input ${options.input} must be an AC voltage or current source in the circuit.`,
    );
  }
  const inputPhasor = acSourcePhasor(input);
  if (abs(inputPhasor) === 0) {
    return invalid(
      `${input.id} has zero amplitude, so there is nothing to measure the response against.`,
    );
  }
  const output = options.output;
  if (output.kind === 'voltage') {
    for (const node of [output.positive, output.negative ?? GROUND_NODE]) {
      if (!circuit.nodes.includes(node))
        return invalid(`The output node ${node} is not in the circuit.`);
    }
  } else if (!circuit.elements.some((e) => e.id === output.elementId)) {
    return invalid(`The output element ${output.elementId} is not in the circuit.`);
  }
  const deactivated = circuit.elements
    .filter((e) => isAcSource(e) && e.id !== input.id)
    .map((e) => e.id);
  const phasorOf = (element: Element): Complex =>
    element.id === input.id ? inputPhasor : { re: 0, im: 0 };

  const checkWorst = new Map<string, VerificationCheck>();
  const unsolved: number[] = [];
  const failures: Diagnostic[] = [];

  const evaluate = (frequencyHz: number): Omit<SweepPoint, 'phaseUnwrappedDeg'> | undefined => {
    const omega = 2 * Math.PI * frequencyHz;
    const policy = acPolicy(omega, phasorOf);
    const solved = solveAcSystem(circuit, policy);
    if (!solved.ok) {
      unsolved.push(frequencyHz);
      if (failures.length === 0) failures.push(...solved.diagnostics);
      return undefined;
    }
    const built = buildAcResults(circuit, solved.solution, policy);
    for (const check of verifyAc(
      circuit,
      built,
      omega,
      policy,
      solved.solution.relativeResidual,
      solved.solution.condition.value,
    )) {
      const worst = checkWorst.get(check.id);
      const keep = worst === undefined || check.error > worst.error ? check : worst;
      checkWorst.set(check.id, { ...keep, passed: (worst?.passed ?? true) && check.passed });
    }
    let out: Complex;
    if (output.kind === 'voltage') {
      out = sub(
        built.nodeVoltages[output.positive]!,
        built.nodeVoltages[output.negative ?? GROUND_NODE]!,
      );
    } else {
      out = built.elements[output.elementId]!.current;
    }
    const transfer = div(out, inputPhasor);
    const magnitude = abs(transfer);
    return {
      frequencyHz,
      omega,
      transfer,
      magnitude,
      magnitudeDb: magnitude === 0 ? -Infinity : 20 * Math.log10(magnitude),
      phaseDeg: (arg(transfer) * 180) / Math.PI,
    };
  };

  const raw: Omit<SweepPoint, 'phaseUnwrappedDeg'>[] = [];
  for (const f of sweepFrequencies(options)) {
    const point = evaluate(f);
    if (point !== undefined) raw.push(point);
  }
  if (raw.length === 0) return failed(failures);

  const unwrapped = unwrapPhases(raw.map((p) => p.phaseDeg));
  const swept: SweepPoint[] = raw.map((point, index) => ({
    ...point,
    phaseUnwrappedDeg: unwrapped[index]!,
  }));

  let peakIndex = 0;
  for (const [index, point] of swept.entries()) {
    if (point.magnitude > swept[peakIndex]!.magnitude) peakIndex = index;
  }
  let peak = swept[peakIndex]!;
  // The sampled maximum can be a few percent below the true one on a sharp resonance. Refine it by a
  // golden-section search between the neighbouring samples, so the -3 dB level is measured from the real peak.
  if (swept.length > 1 && peak.magnitude > 0) {
    const ratio = (Math.sqrt(5) - 1) / 2;
    let low = Math.log(swept[Math.max(0, peakIndex - 1)]!.frequencyHz);
    let high = Math.log(swept[Math.min(swept.length - 1, peakIndex + 1)]!.frequencyHz);
    let best: Omit<SweepPoint, 'phaseUnwrappedDeg'> = peak;
    const probe = (logF: number): number => {
      const p = evaluate(Math.exp(logF));
      if (p === undefined) return -Infinity;
      if (p.magnitude > best.magnitude) best = p;
      return p.magnitude;
    };
    let x1 = high - ratio * (high - low);
    let x2 = low + ratio * (high - low);
    let f1 = probe(x1);
    let f2 = probe(x2);
    for (let step = 0; step < 60 && high - low > 1e-13; step += 1) {
      if (f1 < f2) {
        low = x1;
        x1 = x2;
        f1 = f2;
        x2 = low + ratio * (high - low);
        f2 = probe(x2);
      } else {
        high = x2;
        x2 = x1;
        f2 = f1;
        x1 = high - ratio * (high - low);
        f1 = probe(x1);
      }
    }
    if (best.magnitude > peak.magnitude) {
      peak = {
        ...best,
        phaseUnwrappedDeg: best.phaseDeg + (peak.phaseUnwrappedDeg - peak.phaseDeg),
      };
    }
  }
  const level = peak.magnitude / Math.SQRT2;

  // Locate the half-power crossings between samples, then refine each by bisection on frequency,
  // so the cutoff is a solved frequency and not an interpolated one.
  const cutoffs: SweepCutoff[] = [];
  if (peak.magnitude > 0) {
    for (let i = 1; i < swept.length; i += 1) {
      const a = swept[i - 1]!;
      const b = swept[i]!;
      const above = (m: number): boolean => m >= level;
      if (above(a.magnitude) === above(b.magnitude)) continue;
      let low = a.frequencyHz;
      let high = b.frequencyHz;
      const lowAbove = above(a.magnitude);
      for (let step = 0; step < 80 && high / low - 1 > 1e-13; step += 1) {
        const mid = Math.sqrt(low * high);
        const p = evaluate(mid);
        if (p === undefined) break;
        if (above(p.magnitude) === lowAbove) low = mid;
        else high = mid;
      }
      cutoffs.push({
        frequencyHz: Math.sqrt(low * high),
        direction: lowAbove ? 'falling' : 'rising',
      });
    }
  }
  let bandwidthHz: number | null = null;
  const rising = cutoffs.find((c) => c.direction === 'rising');
  const falling =
    rising === undefined
      ? undefined
      : cutoffs.find((c) => c.direction === 'falling' && c.frequencyHz > rising.frequencyHz);
  if (rising !== undefined && falling !== undefined)
    bandwidthHz = falling.frequencyHz - rising.frequencyHz;

  const checks = [...checkWorst.values()];
  checks.push({
    id: 'points',
    label: 'Every requested frequency could be solved',
    passed: unsolved.length === 0,
    error: unsolved.length,
    tolerance: 0,
    ...(unsolved.length > 0
      ? {
          note: `Could not solve at ${unsolved
            .slice(0, 5)
            .map((f) => `${f} Hz`)
            .join(', ')}${unsolved.length > 5 ? ' and others' : ''}.`,
        }
      : {}),
  });
  const diagnostics: Diagnostic[] = [...failures];
  if (unsolved.length > 0) {
    diagnostics.push(
      createDiagnostic(
        'W_ILL_CONDITIONED',
        `The circuit could not be solved at ${unsolved.length} of the frequencies, which usually means an undamped resonance. Those points are missing from the result.`,
        {
          suggestion:
            'Add some resistance (for example the inductor winding resistance), or avoid the exact resonant frequency.',
        },
      ),
    );
  }
  const report = makeReport(checks);
  if (!report.verified && unsolved.length === 0) {
    diagnostics.push(
      createDiagnostic(
        'W_ILL_CONDITIONED',
        `The result did not pass verification: ${report.checks
          .filter((c) => !c.passed)
          .map((c) => c.label)
          .join('; ')}.`,
        { suggestion: 'Treat the values as approximate, or rescale the circuit.' },
      ),
    );
  }

  return {
    status: 'ok',
    input: input.id,
    output,
    transferUnit: `${unitOf(output.kind)}/${unitOf(input.type === 'ac_voltage' ? 'voltage' : 'current')}`,
    points: swept,
    peak,
    halfPowerLevel: level,
    cutoffs,
    bandwidthHz,
    deactivated,
    verification: report,
    diagnostics,
    engineVersion: ENGINE_VERSION,
  };
}

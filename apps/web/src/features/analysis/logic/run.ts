import {
  abs,
  arg,
  formatValue,
  solveAC,
  solveACSweep,
  solveOperatingPoint,
  solveFundamental,
  solveMethod,
  solveTheorem,
  solveTransient,
} from '@eee/circuit-engine';
import type {
  ACResult,
  ACSweepResult,
  Circuit,
  Complex,
  DCResult,
  Diagnostic,
  FundamentalResult,
  MethodResult,
  Quantity,
  Step,
  TheoremResult,
  TransientResult,
  VerificationReport,
} from '@eee/circuit-engine';
import type { AnalysisRequest } from './catalog';

export type AnalysisOutcome =
  | { kind: 'dc'; result: DCResult }
  | { kind: 'theorem'; result: TheoremResult }
  | { kind: 'method'; result: MethodResult }
  | { kind: 'fundamental'; result: FundamentalResult }
  | { kind: 'ac'; result: ACResult }
  | { kind: 'ac-sweep'; result: ACSweepResult }
  | { kind: 'transient'; result: TransientResult };

/** Run a request on a compiled circuit. Pure, so it runs in the page, in a worker, or in a test. */
export function runAnalysis(circuit: Circuit, request: AnalysisRequest): AnalysisOutcome {
  switch (request.kind) {
    case 'dc':
      // A circuit with devices is solved by Newton's method; one without them by the linear solver, unchanged.
      return { kind: 'dc', result: solveOperatingPoint(circuit) };
    case 'theorem':
      return { kind: 'theorem', result: solveTheorem(circuit, request.request) };
    case 'method':
      return { kind: 'method', result: solveMethod(circuit, request.request) };
    case 'fundamental':
      return { kind: 'fundamental', result: solveFundamental(request.request, circuit) };
    case 'ac':
      return { kind: 'ac', result: solveAC(circuit, request.options) };
    case 'ac-sweep':
      return { kind: 'ac-sweep', result: solveACSweep(circuit, request.options) };
    case 'transient':
      return { kind: 'transient', result: solveTransient(circuit, request.options) };
  }
}

export interface AnswerRow {
  label: string;
  value: string;
}

/** What the results view needs, whatever kind of analysis produced it. */
export interface OutcomeSummary {
  /** `ok`, or why there is no result. */
  status: 'ok' | 'not_applicable' | 'failed';
  /** Set only for results that carry a verification report. */
  verification: VerificationReport | null;
  answers: AnswerRow[];
  steps: Step[];
  reasons: string[];
  diagnostics: Diagnostic[];
  theory: { summary: string; formulasLatex: string[] } | null;
  interpretation: string | null;
  plot: {
    title: string;
    xLabel: string;
    yLabel: string;
    points: { x: number; y: number }[];
  } | null;
  equations: { id: string; label: string; latex: string }[];
  /** Gain and phase against frequency, for a frequency sweep. */
  bode: BodeData | null;
  /** Signals against time, for a transient analysis. */
  series: SeriesData | null;
}

export interface BodeData {
  points: { frequencyHz: number; magnitudeDb: number; phaseDeg: number }[];
  /** The -3 dB frequencies. */
  cutoffs: number[];
  peakFrequencyHz: number;
  /** What the gain is: for example `V/V`. */
  unit: string;
}

export interface SeriesSignal {
  id: string;
  label: string;
  unit: 'V' | 'A';
  values: number[];
}

export interface SeriesData {
  time: number[];
  signals: SeriesSignal[];
}

/** Display text for a quantity. Infinite and undefined values are spelled out, never shown as "null". */
export function quantityText(q: Quantity): string {
  if (typeof q.value === 'number' && !Number.isFinite(q.value))
    return q.value > 0 ? `∞ ${q.unit}`.trim() : q.value < 0 ? `-∞ ${q.unit}`.trim() : 'undefined';
  return formatValue(q.value as number, q.unit);
}

function rows(answer: Record<string, Quantity>): AnswerRow[] {
  return Object.entries(answer).map(([label, q]) => ({ label, value: quantityText(q) }));
}

const EMPTY: Omit<OutcomeSummary, 'status'> = {
  verification: null,
  answers: [],
  steps: [],
  reasons: [],
  diagnostics: [],
  theory: null,
  interpretation: null,
  plot: null,
  equations: [],
  bode: null,
  series: null,
};

export function summarise(outcome: AnalysisOutcome): OutcomeSummary {
  switch (outcome.kind) {
    case 'dc': {
      const r = outcome.result;
      if (r.status === 'failed')
        return {
          ...EMPTY,
          status: 'failed',
          diagnostics: r.diagnostics,
          reasons: r.diagnostics.map((d) => d.message),
        };
      const answers: AnswerRow[] = [
        ...Object.entries(r.nodeVoltages)
          .filter(([node]) => node !== '0')
          .map(([node, v]) => ({ label: `V(${node})`, value: formatValue(v, 'V') })),
        ...Object.values(r.elements).map((e) => ({
          label: `I(${e.id})`,
          value: `${formatValue(e.current, 'A')}, P = ${formatValue(e.power, 'W')}`,
        })),
        { label: 'Power delivered', value: formatValue(r.totals.delivered, 'W') },
      ];
      return {
        ...EMPTY,
        status: 'ok',
        verification: r.verification,
        answers,
        diagnostics: r.diagnostics,
      };
    }
    case 'theorem': {
      const r = outcome.result;
      if (r.status !== 'ok')
        return { ...EMPTY, status: r.status, reasons: r.reasons, diagnostics: r.diagnostics };
      return {
        ...EMPTY,
        status: 'ok',
        verification: r.verification,
        answers: rows(r.answer),
        steps: r.steps,
        diagnostics: r.diagnostics,
        theory: r.theory,
        interpretation: r.interpretation,
        plot: r.plot ?? null,
      };
    }
    case 'method': {
      const r = outcome.result;
      if (r.status !== 'ok')
        return { ...EMPTY, status: r.status, reasons: r.reasons, diagnostics: r.diagnostics };
      return {
        ...EMPTY,
        status: 'ok',
        verification: r.verification,
        answers: rows(r.answer),
        steps: r.steps,
        diagnostics: r.diagnostics,
        theory: r.theory,
        equations: r.equations,
      };
    }
    case 'fundamental': {
      const r = outcome.result;
      if (r.status === 'failed')
        return { ...EMPTY, status: 'failed', reasons: r.reasons, diagnostics: r.diagnostics };
      return {
        ...EMPTY,
        status: 'ok',
        verification: r.verification,
        answers: rows(r.answer),
        steps: r.steps,
      };
    }
    case 'ac':
      return summariseAc(outcome.result);
    case 'ac-sweep':
      return summariseSweep(outcome.result);
    case 'transient':
      return summariseTransient(outcome.result);
  }
}

function failedSummary(diagnostics: Diagnostic[]): OutcomeSummary {
  return {
    ...EMPTY,
    status: 'failed',
    diagnostics,
    reasons: diagnostics.map((d) => d.message),
  };
}

/**
 * A phasor as "magnitude ∠ angle", for example `10 V ∠ -90°`. Magnitudes below `floor` are rounding noise
 * relative to the circuit's scale and are shown as zero, so a part with no current does not read as "3 aA".
 */
export function phasorText(z: Complex, unit: string, floor = 0): string {
  const magnitude = abs(z);
  if (magnitude === 0 || magnitude <= floor) return `0 ${unit}`;
  const degrees = (arg(z) * 180) / Math.PI;
  const angle = Math.abs(degrees) < 5e-7 ? 0 : degrees;
  return `${formatValue(magnitude, unit)} ∠ ${angle.toFixed(2)}°`;
}

function summariseAc(r: ACResult): OutcomeSummary {
  if (r.status === 'failed') return failedSummary(r.diagnostics);
  const voltages = Object.values(r.nodeVoltages);
  const currents = Object.values(r.elements).flatMap((e) => Object.values(e.terminalCurrents));
  const voltageFloor = 1e-12 * Math.max(0, ...voltages.map(abs));
  const currentFloor = 1e-12 * Math.max(0, ...currents.map(abs));
  const noise = (value: number, scale: number): number => (Math.abs(value) <= scale ? 0 : value);
  const powerScale = 1e-12 * Math.max(0, ...Object.values(r.elements).map((e) => e.power.apparent));
  const answers: AnswerRow[] = [
    { label: 'Frequency', value: formatValue(r.frequencyHz, 'Hz') },
    { label: 'Angular frequency', value: formatValue(r.omega, 'rad/s') },
    ...Object.entries(r.nodeVoltages)
      .filter(([node]) => node !== '0')
      .map(([node, v]) => ({ label: `V(${node})`, value: phasorText(v, 'V', voltageFloor) })),
    ...Object.values(r.elements).map((e) => ({
      label: `I(${e.id})`,
      value: `${phasorText(e.current, 'A', currentFloor)}, P = ${formatValue(noise(e.power.active, powerScale), 'W')}, Q = ${formatValue(noise(e.power.reactive, powerScale), 'var')}`,
    })),
    { label: 'Average power delivered', value: formatValue(r.totals.activeDelivered, 'W') },
    { label: 'Reactive power absorbed', value: formatValue(r.totals.reactiveAbsorbed, 'var') },
    { label: 'Reactive power supplied', value: formatValue(r.totals.reactiveSupplied, 'var') },
  ];
  return {
    ...EMPTY,
    status: 'ok',
    verification: r.verification,
    answers,
    diagnostics: r.diagnostics,
    interpretation:
      'Phasors are peak values with angles measured from the cosine reference; divide a magnitude by √2 for the rms value. P is the average power a part absorbs and Q its reactive power. A negative P means the part delivers power.',
  };
}

function summariseSweep(r: ACSweepResult): OutcomeSummary {
  if (r.status === 'failed') return failedSummary(r.diagnostics);
  const finite = (db: number): number => (Number.isFinite(db) ? db : -300);
  const output =
    r.output.kind === 'voltage'
      ? `V(${r.output.positive}${r.output.negative === undefined ? '' : ` − ${r.output.negative}`})`
      : `I(${r.output.elementId})`;
  const answers: AnswerRow[] = [
    { label: 'Response', value: `${output} / ${r.input} (${r.transferUnit})` },
    {
      label: 'Peak gain',
      value: `${formatValue(r.peak.magnitude, r.transferUnit)} (${r.peak.magnitudeDb.toFixed(2)} dB) at ${formatValue(r.peak.frequencyHz, 'Hz')}`,
    },
    ...r.cutoffs.map((c, index) => ({
      label: `−3 dB point ${index + 1} (${c.direction})`,
      value: formatValue(c.frequencyHz, 'Hz'),
    })),
    ...(r.bandwidthHz === null
      ? []
      : [{ label: 'Bandwidth', value: formatValue(r.bandwidthHz, 'Hz') }]),
    ...(r.deactivated.length === 0
      ? []
      : [{ label: 'Switched off', value: r.deactivated.join(', ') }]),
  ];
  return {
    ...EMPTY,
    status: 'ok',
    verification: r.verification,
    answers,
    diagnostics: r.diagnostics,
    bode: {
      points: r.points.map((p) => ({
        frequencyHz: p.frequencyHz,
        magnitudeDb: finite(p.magnitudeDb),
        phaseDeg: p.phaseUnwrappedDeg,
      })),
      cutoffs: r.cutoffs.map((c) => c.frequencyHz),
      peakFrequencyHz: r.peak.frequencyHz,
      unit: r.transferUnit,
    },
    interpretation:
      'The −3 dB points are where the gain falls to 1/√2 of its largest value in the swept range, found by solving at those frequencies.',
  };
}

function summariseTransient(r: TransientResult): OutcomeSummary {
  if (r.status === 'failed') return failedSummary(r.diagnostics);
  const signals: SeriesSignal[] = [
    ...Object.entries(r.nodeVoltages)
      .filter(([node]) => node !== '0')
      .map(([node, values]) => ({
        id: `v:${node}`,
        label: `V(${node})`,
        unit: 'V' as const,
        values,
      })),
    ...Object.entries(r.elementCurrents).map(([id, values]) => ({
      id: `i:${id}`,
      label: `I(${id})`,
      unit: 'A' as const,
      values,
    })),
  ];
  const range = (values: number[]): { first: number; last: number; min: number; max: number } => ({
    first: values[0] ?? 0,
    last: values[values.length - 1] ?? 0,
    min: Math.min(...values),
    max: Math.max(...values),
  });
  const answers: AnswerRow[] = [
    { label: 'Stop time', value: formatValue(r.stopTime, 's') },
    { label: 'Time step used', value: `${formatValue(r.timeStep, 's')} (${r.steps} steps)` },
    {
      label: 'Estimated error',
      value: `${(100 * Math.max(r.estimatedError.voltage, r.estimatedError.current)).toPrecision(2)} % of the peak value`,
    },
    ...signals.map((signal) => {
      const { first, last, min, max } = range(signal.values);
      return {
        label: signal.label,
        value: `${formatValue(first, signal.unit)} → ${formatValue(last, signal.unit)} (min ${formatValue(min, signal.unit)}, max ${formatValue(max, signal.unit)})`,
      };
    }),
  ];
  return {
    ...EMPTY,
    status: 'ok',
    verification: r.verification,
    answers,
    diagnostics: r.diagnostics,
    series: { time: r.time, signals },
    interpretation:
      r.sampleStride > 1
        ? `The graph shows every ${r.sampleStride}th step; the checks used every step.`
        : null,
  };
}

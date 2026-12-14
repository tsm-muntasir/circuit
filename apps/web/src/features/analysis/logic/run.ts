import {
  formatValue,
  solveDC,
  solveFundamental,
  solveMethod,
  solveTheorem,
} from '@eee/circuit-engine';
import type {
  Circuit,
  DCResult,
  Diagnostic,
  FundamentalResult,
  MethodResult,
  Quantity,
  Step,
  TheoremResult,
  VerificationReport,
} from '@eee/circuit-engine';
import type { AnalysisRequest } from './catalog';

export type AnalysisOutcome =
  | { kind: 'dc'; result: DCResult }
  | { kind: 'theorem'; result: TheoremResult }
  | { kind: 'method'; result: MethodResult }
  | { kind: 'fundamental'; result: FundamentalResult };

/** Run a request on a compiled circuit. Pure, so it runs in the page, in a worker, or in a test. */
export function runAnalysis(circuit: Circuit, request: AnalysisRequest): AnalysisOutcome {
  switch (request.kind) {
    case 'dc':
      return { kind: 'dc', result: solveDC(circuit) };
    case 'theorem':
      return { kind: 'theorem', result: solveTheorem(circuit, request.request) };
    case 'method':
      return { kind: 'method', result: solveMethod(circuit, request.request) };
    case 'fundamental':
      return { kind: 'fundamental', result: solveFundamental(request.request, circuit) };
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
  }
}

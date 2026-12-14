import { factorize, solveRefined } from '../linalg/lu.ts';
import type { EquationRecord } from './types.ts';

/**
 * A linear equation `sum(coefficient * unknown) = rhs`, kept as data. The methods build their
 * equations in this form, show them, and then solve exactly the equations they showed.
 */
export interface Equation {
  id: string;
  kind: EquationRecord['kind'];
  label: string;
  coefficients: Map<string, number>;
  rhs: number;
}

export function makeEquation(id: string, kind: Equation['kind'], label: string): Equation {
  return { id, kind, label, coefficients: new Map(), rhs: 0 };
}

export function addTerm(equation: Equation, unknown: string, coefficient: number): void {
  equation.coefficients.set(unknown, (equation.coefficients.get(unknown) ?? 0) + coefficient);
}

/** Drop terms that cancelled exactly, so a displayed equation shows only what matters. */
export function tidy(equation: Equation): Equation {
  for (const [unknown, coefficient] of [...equation.coefficients]) {
    if (Math.abs(coefficient) < 1e-15 * (1 + Math.abs(equation.rhs)))
      equation.coefficients.delete(unknown);
  }
  return equation;
}

/** A number for LaTeX, to four significant digits, in scientific form when very large or small. */
export function texNumber(value: number): string {
  if (value === 0) return '0';
  const magnitude = Math.abs(value);
  if (magnitude >= 1e-3 && magnitude < 1e6) return String(Number(value.toPrecision(4)));
  const [mantissa, exponent] = value.toExponential(3).split('e') as [string, string];
  return `${Number(mantissa)}\\times 10^{${Number(exponent)}}`;
}

export function renderEquation(
  equation: Equation,
  symbol: (unknown: string) => string,
  order: readonly string[],
): string {
  const terms = order.filter((u) => (equation.coefficients.get(u) ?? 0) !== 0);
  let left = '';
  terms.forEach((unknown, index) => {
    const c = equation.coefficients.get(unknown)!;
    const magnitude = Math.abs(c);
    const body = magnitude === 1 ? symbol(unknown) : `${texNumber(magnitude)}\\,${symbol(unknown)}`;
    if (index === 0) left += c < 0 ? `-${body}` : body;
    else left += c < 0 ? ` - ${body}` : ` + ${body}`;
  });
  return `${left === '' ? '0' : left} = ${texNumber(equation.rhs)}`;
}

export function toRecord(
  equation: Equation,
  symbol: (unknown: string) => string,
  order: readonly string[],
): EquationRecord {
  return {
    id: equation.id,
    kind: equation.kind,
    label: equation.label,
    latex: renderEquation(equation, symbol, order),
  };
}

export function matrixLatex(
  equations: readonly Equation[],
  order: readonly string[],
  symbol: (unknown: string) => string,
): string {
  const rows = equations.map((e) =>
    order.map((u) => texNumber(e.coefficients.get(u) ?? 0)).join(' & '),
  );
  return `\\begin{bmatrix} ${rows.join(' \\\\ ')} \\end{bmatrix} \\begin{bmatrix} ${order.map(symbol).join(' \\\\ ')} \\end{bmatrix} = \\begin{bmatrix} ${equations.map((e) => texNumber(e.rhs)).join(' \\\\ ')} \\end{bmatrix}`;
}

export type SystemResult =
  | { ok: true; values: Map<string, number>; relativeResidual: number }
  | { ok: false; reason: string };

/** Solve the equations for the unknowns, which must be as many as the equations. */
export function solveEquations(
  unknowns: readonly string[],
  equations: readonly Equation[],
): SystemResult {
  const n = unknowns.length;
  if (equations.length !== n) {
    return {
      ok: false,
      reason: `There are ${equations.length} equations for ${n} unknowns, so the equations cannot be solved as set up.`,
    };
  }
  if (n === 0) return { ok: true, values: new Map(), relativeResidual: 0 };
  const a = new Float64Array(n * n);
  const b = new Float64Array(n);
  equations.forEach((equation, row) => {
    unknowns.forEach((unknown, column) => {
      a[row * n + column] = equation.coefficients.get(unknown) ?? 0;
    });
    b[row] = equation.rhs;
  });
  const factored = factorize(a, n);
  if (!factored.ok) {
    return {
      ok: false,
      reason: `The equations are not independent: ${unknowns[factored.column]} is not determined by the others.`,
    };
  }
  const solved = solveRefined(factored.factorization, a, b);
  return {
    ok: true,
    values: new Map(unknowns.map((u, i) => [u, solved.x[i]!])),
    relativeResidual: solved.relativeResidual,
  };
}

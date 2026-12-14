import { texQuantity, textQuantity } from '../trace/latex.ts';
import type { Quantity, Step } from '../trace/types.ts';
import { NOISE_FLOOR, TOLERANCE, checkRelative, makeReport } from '../verify/report.ts';
import { ENGINE_VERSION } from '../version.ts';
import { failedFundamental } from './failure.ts';
import type { FundamentalResult } from './types.ts';

export interface OhmInput {
  voltage?: number;
  current?: number;
  resistance?: number;
  power?: number;
}

type Name = 'voltage' | 'current' | 'resistance' | 'power';
const UNIT: Record<Name, string> = { voltage: 'V', current: 'A', resistance: 'Ω', power: 'W' };
const SYMBOL: Record<Name, string> = { voltage: 'V', current: 'I', resistance: 'R', power: 'P' };

function relative(a: number, b: number): number {
  const scale = Math.max(Math.abs(a), Math.abs(b));
  return scale <= NOISE_FLOOR ? 0 : Math.abs(a - b) / scale;
}

/**
 * Ohm's law and the power formulas. Give exactly two of voltage, current, resistance and power
 * and the other two are found, with the formula used for each shown as a step.
 */
export function solveOhm(input: OhmInput): FundamentalResult {
  const given = (Object.keys(UNIT) as Name[]).filter((name) => input[name] !== undefined);
  if (given.length !== 2) {
    return failedFundamental('ohm', [
      `Give exactly two of voltage, current, resistance and power. ${given.length} were given.`,
    ]);
  }
  for (const name of given) {
    if (!Number.isFinite(input[name]!))
      return failedFundamental('ohm', [`The ${name} is not a finite number.`]);
  }
  if (input.resistance !== undefined && !(input.resistance > 0)) {
    return failedFundamental('ohm', ['Resistance must be greater than zero.']);
  }
  if (input.power !== undefined && input.resistance !== undefined && input.power < 0) {
    return failedFundamental('ohm', [
      'A resistor cannot have negative power. Power is V×I and is never negative for a resistance.',
    ]);
  }

  let { voltage: v, current: i, resistance: r, power: p } = input;
  const steps: Step[] = [];
  const known = given
    .map((name) => `${SYMBOL[name]} = ${textQuantity(input[name]!, UNIT[name])}`)
    .join(' and ');
  steps.push({ id: 'given', kind: 'identify', title: 'What is known', text: `Known: ${known}.` });

  const note = (name: Name, value: number, formulaLatex: string, why: string): void => {
    steps.push({
      id: name,
      kind: 'solve',
      title: `Find the ${name}`,
      text: `${why} ${SYMBOL[name]} = ${textQuantity(value, UNIT[name])}.`,
      latex: [formulaLatex],
      answer: { quantity: { value, unit: UNIT[name] } satisfies Quantity, relTol: 1e-3 },
    });
  };

  const pair = new Set(given);
  const has = (...names: Name[]): boolean => names.every((n) => pair.has(n));

  if (has('voltage', 'current')) {
    if (i === 0)
      return failedFundamental('ohm', [
        'The current is zero, so the resistance would be infinite (an open circuit).',
      ]);
    r = v! / i!;
    p = v! * i!;
    note(
      'resistance',
      r,
      `R = \\frac{V}{I} = \\frac{${texQuantity(v!, 'V')}}{${texQuantity(i!, 'A')}} = ${texQuantity(r, 'Ω')}`,
      "By Ohm's law, R = V / I.",
    );
    note('power', p, `P = VI = ${texQuantity(p, 'W')}`, 'Power is P = V × I.');
  } else if (has('voltage', 'resistance')) {
    i = v! / r!;
    p = (v! * v!) / r!;
    note(
      'current',
      i,
      `I = \\frac{V}{R} = \\frac{${texQuantity(v!, 'V')}}{${texQuantity(r!, 'Ω')}} = ${texQuantity(i, 'A')}`,
      "By Ohm's law, I = V / R.",
    );
    note('power', p, `P = \\frac{V^2}{R} = ${texQuantity(p, 'W')}`, 'Power is P = V² / R.');
  } else if (has('current', 'resistance')) {
    v = i! * r!;
    p = i! * i! * r!;
    note(
      'voltage',
      v,
      `V = IR = ${texQuantity(i!, 'A')} \\times ${texQuantity(r!, 'Ω')} = ${texQuantity(v, 'V')}`,
      "By Ohm's law, V = I × R.",
    );
    note('power', p, `P = I^2 R = ${texQuantity(p, 'W')}`, 'Power is P = I² × R.');
  } else if (has('voltage', 'power')) {
    if (v === 0)
      return failedFundamental('ohm', [
        'The voltage is zero, so the current cannot be found from the power.',
      ]);
    i = p! / v!;
    r = (v! * v!) / p!;
    if (!Number.isFinite(r) || !(r > 0))
      return failedFundamental('ohm', [
        'These values do not describe a resistor: its resistance would not be positive and finite.',
      ]);
    note('current', i, `I = \\frac{P}{V} = ${texQuantity(i, 'A')}`, 'From P = V × I, I = P / V.');
    note(
      'resistance',
      r,
      `R = \\frac{V^2}{P} = ${texQuantity(r, 'Ω')}`,
      'From P = V² / R, R = V² / P.',
    );
  } else if (has('current', 'power')) {
    if (i === 0)
      return failedFundamental('ohm', [
        'The current is zero, so the voltage cannot be found from the power.',
      ]);
    v = p! / i!;
    r = p! / (i! * i!);
    if (!Number.isFinite(r) || !(r > 0))
      return failedFundamental('ohm', [
        'These values do not describe a resistor: its resistance would not be positive and finite.',
      ]);
    note('voltage', v, `V = \\frac{P}{I} = ${texQuantity(v, 'V')}`, 'From P = V × I, V = P / I.');
    note(
      'resistance',
      r,
      `R = \\frac{P}{I^2} = ${texQuantity(r, 'Ω')}`,
      'From P = I² × R, R = P / I².',
    );
  } else {
    // resistance and power
    v = Math.sqrt(p! * r!);
    i = Math.sqrt(p! / r!);
    note(
      'voltage',
      v,
      `V = \\sqrt{PR} = ${texQuantity(v, 'V')}`,
      'From P = V² / R, V = √(P × R). The positive root is taken, so the voltage and current are shown with the polarity that makes them positive.',
    );
    note(
      'current',
      i,
      `I = \\sqrt{\\frac{P}{R}} = ${texQuantity(i, 'A')}`,
      'From P = I² × R, I = √(P / R).',
    );
  }

  const report = makeReport([
    checkRelative('ohm.v-eq-ir', 'V = I × R', relative(v!, i! * r!), TOLERANCE.identity),
    checkRelative('ohm.p-eq-vi', 'P = V × I', relative(p!, v! * i!), TOLERANCE.identity),
  ]);
  return {
    status: 'ok',
    topic: 'ohm',
    answer: {
      voltage: { value: v!, unit: 'V' },
      current: { value: i!, unit: 'A' },
      resistance: { value: r!, unit: 'Ω' },
      power: { value: p!, unit: 'W' },
    },
    steps,
    verification: report,
    engineVersion: ENGINE_VERSION,
  };
}

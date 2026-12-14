import type { DCSolved } from '../analysis/types.ts';
import type { Circuit } from '../compile/circuit.ts';
import { texQuantity, textQuantity } from '../trace/latex.ts';
import type { Quantity, Step } from '../trace/types.ts';
import { NOISE_FLOOR, TOLERANCE, checkRelative, makeReport } from '../verify/report.ts';
import { ENGINE_VERSION } from '../version.ts';
import { failedFundamental } from './failure.ts';
import type { FundamentalResult } from './types.ts';

/**
 * Power in every element of a solved circuit: what each absorbs or delivers, the totals, and
 * the balance. Absorbed power is positive. A source that delivers power has negative absorbed power.
 */
export function powerSummary(solved: DCSolved): FundamentalResult {
  const rows = Object.values(solved.elements).map((e) => ({ id: e.id, power: e.power }));
  const net = rows.reduce((sum, r) => sum + r.power, 0);
  const scale = rows.reduce((sum, r) => sum + Math.abs(r.power), 0);
  const error = scale <= NOISE_FLOOR ? 0 : Math.abs(net) / scale;
  const delivered = rows.filter((r) => r.power < 0).reduce((sum, r) => sum - r.power, 0);
  const absorbed = rows.filter((r) => r.power > 0).reduce((sum, r) => sum + r.power, 0);

  const steps: Step[] = [
    {
      id: 'table',
      kind: 'equation',
      title: 'Power in each element',
      text:
        rows
          .map((r) =>
            `${r.id}: ${textQuantity(r.power, 'W')} ${r.power < 0 ? '(delivers)' : r.power > 0 ? '(absorbs)' : ''}`.trim(),
          )
          .join('; ') + '.',
      latex: ['P = V I \\text{ for each element}'],
    },
    {
      id: 'balance',
      kind: 'result',
      title: 'Power balance',
      text: `Power delivered by sources: ${textQuantity(delivered, 'W')}. Power absorbed: ${textQuantity(absorbed, 'W')}. They are equal, because energy is conserved.`,
      latex: [
        `\\sum P_{delivered} = ${texQuantity(delivered, 'W')} \\qquad \\sum P_{absorbed} = ${texQuantity(absorbed, 'W')}`,
      ],
    },
  ];
  return {
    status: 'ok',
    topic: 'power',
    answer: {
      delivered: { value: delivered, unit: 'W' },
      absorbed: { value: absorbed, unit: 'W' },
      ...Object.fromEntries(
        rows.map((r) => [`P.${r.id}`, { value: r.power, unit: 'W' } satisfies Quantity]),
      ),
    },
    steps,
    verification: makeReport([
      checkRelative('power', 'Power delivered equals power absorbed', error, TOLERANCE.power),
    ]),
    engineVersion: ENGINE_VERSION,
  };
}

/** Energy used by a constant power over a time: w = P × t. */
export function energy(powerWatts: number, seconds: number): FundamentalResult {
  if (!Number.isFinite(powerWatts) || !Number.isFinite(seconds))
    return failedFundamental('energy', ['Power and time must be finite numbers.']);
  if (seconds < 0) return failedFundamental('energy', ['Time cannot be negative.']);
  const joules = powerWatts * seconds;
  const kilowattHours = joules / 3.6e6;
  return {
    status: 'ok',
    topic: 'energy',
    answer: {
      energy: { value: joules, unit: 'J' },
      kilowattHours: { value: kilowattHours, unit: 'kWh' },
    },
    steps: [
      {
        id: 'energy',
        kind: 'solve',
        title: 'Energy',
        text: `For constant power, energy is w = P × t = ${textQuantity(powerWatts, 'W')} × ${textQuantity(seconds, 's')} = ${textQuantity(joules, 'J')}, which is ${textQuantity(kilowattHours, 'kWh')}.`,
        latex: [
          `w = Pt = ${texQuantity(powerWatts, 'W')} \\times ${texQuantity(seconds, 's')} = ${texQuantity(joules, 'J')}`,
        ],
        answer: { quantity: { value: joules, unit: 'J' }, relTol: 1e-3 },
      },
    ],
    verification: makeReport([
      checkRelative(
        'energy.kwh',
        '1 kWh = 3.6 MJ',
        Math.abs(kilowattHours * 3.6e6 - joules) / Math.max(Math.abs(joules), NOISE_FLOOR),
        TOLERANCE.identity,
      ),
    ]),
    engineVersion: ENGINE_VERSION,
  };
}

/**
 * Energy stored in capacitors (½CV²) and inductors (½LI²) in the DC steady state of a solved circuit.
 */
export function storedEnergy(circuit: Circuit, solved: DCSolved): FundamentalResult {
  const rows: { id: string; joules: number; formula: string }[] = [];
  for (const element of circuit.elements) {
    const result = solved.elements[element.id]!;
    if (element.type === 'capacitor') {
      const c = element.params['capacitance'] as number;
      rows.push({
        id: element.id,
        joules: 0.5 * c * result.voltage * result.voltage,
        formula: `\\tfrac{1}{2} C V^2`,
      });
    } else if (element.type === 'inductor') {
      const l = element.params['inductance'] as number;
      rows.push({
        id: element.id,
        joules: 0.5 * l * result.current * result.current,
        formula: `\\tfrac{1}{2} L I^2`,
      });
    }
  }
  const total = rows.reduce((sum, r) => sum + r.joules, 0);
  return {
    status: 'ok',
    topic: 'energy',
    answer: {
      total: { value: total, unit: 'J' },
      ...Object.fromEntries(
        rows.map((r) => [`W.${r.id}`, { value: r.joules, unit: 'J' } satisfies Quantity]),
      ),
    },
    steps: [
      {
        id: 'stored',
        kind: 'solve',
        title: 'Stored energy at DC',
        text:
          rows.length === 0
            ? 'The circuit has no capacitors or inductors, so it stores no energy.'
            : rows.map((r) => `${r.id}: ${textQuantity(r.joules, 'J')}`).join('; ') +
              `. Total ${textQuantity(total, 'J')}.`,
        latex: rows.map((r) => `W_{${r.id}} = ${r.formula} = ${texQuantity(r.joules, 'J')}`),
      },
    ],
    verification: makeReport([
      checkRelative(
        'energy.nonnegative',
        'Stored energy is never negative',
        rows.some((r) => r.joules < 0) ? 1 : 0,
        0,
      ),
    ]),
    engineVersion: ENGINE_VERSION,
  };
}

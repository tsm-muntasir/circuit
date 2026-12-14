import { solveDC } from '../analysis/dc.ts';
import { makeResistor, withElements } from '../analysis/circuitOps.ts';
import type { Circuit } from '../compile/circuit.ts';
import { texQuantity, textQuantity } from '../trace/latex.ts';
import type { Quantity, Step } from '../trace/types.ts';
import { NOISE_FLOOR, TOLERANCE, checkRelative, makeReport } from '../verify/report.ts';
import { ENGINE_VERSION } from '../version.ts';
import { checkEquivalentCircuit, theveninEquivalent } from './equivalents.ts';
import { analysePort } from './port.ts';
import type { PortSpec } from './port.ts';
import { commonSteps, refused } from './thevenin.ts';
import type { TheoremResult } from './types.ts';

const q = (value: number, unit: string): Quantity => ({ value, unit });

/** Power in a load R across a Thevenin source: P = Vth² R / (Rth + R)². */
function loadPower(vth: number, rth: number, load: number): number {
  return (vth * vth * load) / ((rth + load) * (rth + load));
}

/**
 * Maximum power transfer (DC): a load takes the most power from a linear network when its
 * resistance equals the Thevenin resistance, and then P_max = Vth² / (4 Rth).
 *
 * Verified two ways: the neighbouring load values take less power, and a full solve of the
 * ORIGINAL network with the optimal load gives the same power as the formula.
 */
export function solveMaxPower(circuit: Circuit, port: PortSpec): TheoremResult {
  const outcome = analysePort(circuit, port);
  if (!outcome.ok) return refused('max-power', outcome);
  const a = outcome.analysis;

  if (!(a.rth > 0)) {
    const reason =
      a.rth === 0
        ? 'The Thevenin resistance is zero, so the network is an ideal voltage source and the power into a load grows without limit as the load resistance falls. There is no maximum.'
        : `The Thevenin resistance is negative (${textQuantity(a.rth, 'Ω')}), so no load resistance gives a maximum. The theorem needs a positive R_th.`;
    return {
      status: 'not_applicable',
      theorem: 'max-power',
      reasons: [reason],
      diagnostics: [{ code: 'E_THEOREM_NOT_APPLICABLE', severity: 'error', message: reason }],
      engineVersion: ENGINE_VERSION,
    };
  }

  const optimal = a.rth;
  const pmax = (a.vth * a.vth) / (4 * a.rth);
  const equivalent = theveninEquivalent(a.vth, a.rth);

  const points: { x: number; y: number }[] = [];
  for (let i = 0; i <= 60; i += 1) {
    const load = a.rth * 10 ** (-2 + (4 * i) / 60);
    points.push({ x: load, y: loadPower(a.vth, a.rth, load) });
  }

  // Check 1: nearby loads take less power.
  let overshoot = 0;
  for (const delta of [0.5, 0.1, 0.01]) {
    for (const load of [optimal * (1 - delta), optimal * (1 + delta)]) {
      overshoot = Math.max(
        overshoot,
        pmax === 0 ? 0 : Math.max(0, loadPower(a.vth, a.rth, load) - pmax) / pmax,
      );
    }
  }
  // Check 2: the original network, solved with the optimal load, delivers the predicted power.
  const full = solveDC(
    withElements(a.open, makeResistor('LOAD_OPT', port.positive, port.negative, optimal)),
  );
  let fullError = 1;
  let fullPower = Number.NaN;
  if (full.status === 'ok') {
    const v = full.nodeVoltages[port.positive]! - full.nodeVoltages[port.negative]!;
    fullPower = (v * v) / optimal;
    const scale = Math.max(Math.abs(fullPower), Math.abs(pmax));
    fullError = scale <= NOISE_FLOOR ? 0 : Math.abs(fullPower - pmax) / scale;
  }
  const report = makeReport([
    ...a.checks,
    ...checkEquivalentCircuit(a, equivalent, 'Thevenin'),
    checkRelative(
      'maxpower.peak',
      'Loads 50%, 10% and 1% either side of R_th take less power',
      overshoot,
      0,
    ),
    checkRelative(
      'maxpower.full-circuit',
      'The original network with the optimal load delivers the predicted power',
      fullError,
      TOLERANCE.identity,
    ),
  ]);

  const steps: Step[] = commonSteps(a);
  steps.push({
    id: 'optimal-load',
    kind: 'solve',
    title: 'Best load resistance',
    text: `Power in the load is P = V_th² R_L / (R_th + R_L)². It is largest when R_L = R_th, so the best load is R_L = ${textQuantity(optimal, 'Ω')}.`,
    latex: [
      'P_L = \\frac{V_{th}^2 R_L}{(R_{th} + R_L)^2}',
      `R_L = R_{th} = ${texQuantity(optimal, 'Ω')}`,
    ],
    answer: { quantity: q(optimal, 'Ω'), relTol: 1e-3 },
  });
  steps.push({
    id: 'pmax',
    kind: 'solve',
    title: 'Maximum power',
    text: `P_max = V_th² / (4 R_th) = (${textQuantity(a.vth, 'V')})² / (4 × ${textQuantity(a.rth, 'Ω')}) = ${textQuantity(pmax, 'W')}.`,
    latex: [`P_{max} = \\frac{V_{th}^2}{4 R_{th}} = ${texQuantity(pmax, 'W')}`],
    answer: { quantity: q(pmax, 'W'), relTol: 1e-3 },
  });
  steps.push({
    id: 'efficiency',
    kind: 'note',
    title: 'About efficiency',
    text: 'At maximum power transfer, half of the power in the Thevenin equivalent is used up inside R_th, so the equivalent is 50% efficient. That does not mean the original circuit wastes half its power. The equivalent only matches what happens at the terminals, not inside the network.',
  });
  if (full.status === 'ok') {
    steps.push({
      id: 'full-check',
      kind: 'check',
      title: 'Check against the original circuit',
      text: `Connect ${textQuantity(optimal, 'Ω')} to the original network and solve it directly: the load takes ${textQuantity(fullPower, 'W')}, which matches P_max.`,
    });
  }
  steps.push({
    id: 'verification',
    kind: 'check',
    title: 'Verification',
    text: report.verified
      ? `All ${report.checks.length} checks passed.`
      : `Verification FAILED: ${report.checks
          .filter((c) => !c.passed)
          .map((c) => c.label)
          .join('; ')}.`,
  });

  return {
    status: 'ok',
    theorem: 'max-power',
    theory: {
      summary:
        'Maximum power transfer: a load receives the most power from a linear source when its resistance equals the Thevenin resistance of the source network (R_L = R_th), and then P_max = V_th² / (4 R_th).',
      formulasLatex: ['R_L = R_{th}', 'P_{max} = \\frac{V_{th}^2}{4 R_{th}}'],
    },
    interpretation: `The load that takes the most power is ${textQuantity(optimal, 'Ω')}, and it receives ${textQuantity(pmax, 'W')}.`,
    steps,
    answer: {
      RL: q(optimal, 'Ω'),
      Pmax: q(pmax, 'W'),
      Vth: q(a.vth, 'V'),
      Rth: q(a.rth, 'Ω'),
      efficiency: q(0.5, ''),
    },
    equivalent,
    plot: {
      title: 'Power in the load',
      xLabel: 'Load resistance (Ω)',
      yLabel: 'Power (W)',
      points,
    },
    verification: report,
    diagnostics: [],
    engineVersion: ENGINE_VERSION,
  };
}

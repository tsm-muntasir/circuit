import { deactivateSources } from '../analysis/circuitOps.ts';
import type { Circuit } from '../compile/circuit.ts';
import { texQuantity, textQuantity } from '../trace/latex.ts';
import type { Quantity, Step } from '../trace/types.ts';
import { makeReport } from '../verify/report.ts';
import { ENGINE_VERSION } from '../version.ts';
import { checkEquivalentCircuit, nortonEquivalent, theveninEquivalent } from './equivalents.ts';
import { analysePort } from './port.ts';
import type { PortAnalysis, PortOutcome, PortSpec } from './port.ts';
import type { TheoremId, TheoremRefused, TheoremResult } from './types.ts';

export function refused(
  theorem: TheoremId,
  outcome: Extract<PortOutcome, { ok: false }>,
): TheoremRefused {
  return {
    status: outcome.status,
    theorem,
    reasons: outcome.reasons,
    diagnostics: outcome.diagnostics,
    engineVersion: ENGINE_VERSION,
  };
}

const q = (value: number, unit: string): Quantity => ({ value, unit });

/** Steps shared by Thevenin and Norton: the port, the open-circuit voltage and the equivalent resistance. */
export function commonSteps(a: PortAnalysis): Step[] {
  const { port } = a;
  const steps: Step[] = [];
  const names = `a (node ${port.positive}) and b (node ${port.negative})`;

  steps.push({
    id: 'port',
    kind: 'identify',
    title: 'Identify the terminals',
    text: `The theorem looks at the circuit from two terminals: ${names}. Terminal a is the positive one, so voltages are measured as V(a) − V(b).`,
    highlight: { nodeIds: [port.positive, port.negative] },
  });

  steps.push({
    id: 'remove-load',
    kind: 'transform',
    title: a.load ? `Remove the load ${a.load.id}` : 'Leave the terminals open',
    text: a.load
      ? `Remove ${a.load.id} (${textQuantity(a.load.resistance, 'Ω')}) from between the terminals. What is left is the network the load was connected to.`
      : 'No load is connected, so the terminals are simply left open.',
    circuit: a.open,
    ...(a.load && { highlight: { elementIds: [a.load.id] } }),
  });

  const va = a.openSolution.nodeVoltages[port.positive]!;
  const vb = a.openSolution.nodeVoltages[port.negative]!;
  steps.push({
    id: 'vth',
    kind: 'solve',
    title: 'Open-circuit voltage Vth',
    text: `With the terminals open, solving the network gives V(a) = ${textQuantity(va, 'V')} and V(b) = ${textQuantity(vb, 'V')}. The open-circuit voltage is V_th = V(a) − V(b) = ${textQuantity(a.vth, 'V')}.`,
    latex: [
      `V_{th} = V_a - V_b = ${texQuantity(va, 'V')} - ${texQuantity(vb, 'V')} = ${texQuantity(a.vth, 'V')}`,
    ],
    answer: { quantity: q(a.vth, 'V'), relTol: 1e-3 },
  });

  steps.push({
    id: 'sources-off',
    kind: 'transform',
    title: 'Switch off the independent sources',
    text: a.hasDependentSources
      ? 'Independent voltage sources become short circuits and independent current sources become open circuits. Dependent (controlled) sources are NOT switched off, because their output depends on the circuit itself, so they stay and the equivalent resistance has to be found with a test source.'
      : 'Independent voltage sources become short circuits and independent current sources become open circuits. The circuit now contains only resistances as seen from the terminals.',
    circuit: deactivateSources(a.open),
  });

  const rthLatex = `R_{th} = \\frac{V_{test}}{I_{test}} = \\frac{${texQuantity(a.rth, 'V')}}{${texQuantity(1, 'A')}} = ${texQuantity(a.rth, 'Ω')}`;
  steps.push({
    id: 'rth',
    kind: 'solve',
    title: 'Equivalent resistance Rth',
    text:
      `Drive the terminals with a 1 A test current and measure the voltage that appears across them. The equivalent resistance is R_th = V_test / I_test = ${textQuantity(a.rth, 'Ω')}.` +
      (a.hasDependentSources
        ? ' This method is required here because of the dependent sources.'
        : ' For circuits without dependent sources this equals the resistance found by combining resistors in series and parallel.') +
      (a.rth < 0
        ? ' The value is negative. That is possible only with dependent sources, which can supply power as well as absorb it.'
        : a.rth === 0
          ? ' A zero resistance means that the terminals behave like an ideal voltage source.'
          : ''),
    latex: [rthLatex],
    circuit: a.testCircuit,
    answer: { quantity: q(a.rth, 'Ω'), relTol: 1e-3 },
  });
  return steps;
}

function checkStep(report: ReturnType<typeof makeReport>): Step {
  const passed = report.checks.filter((c) => c.passed).length;
  return {
    id: 'verification',
    kind: 'check',
    title: 'Verification',
    text: report.verified
      ? `All ${report.checks.length} checks passed. ${report.checks.map((c) => c.label).join('. ')}.`
      : `${report.checks.length - passed} of ${report.checks.length} checks FAILED: ${report.checks
          .filter((c) => !c.passed)
          .map((c) => c.label)
          .join('; ')}. Do not rely on this result.`,
  };
}

/** Thevenin's theorem for a port, optionally with a load that is reconnected to the equivalent. */
export function solveThevenin(circuit: Circuit, port: PortSpec): TheoremResult {
  const outcome = analysePort(circuit, port);
  if (!outcome.ok) return refused('thevenin', outcome);
  const a = outcome.analysis;

  const equivalent = theveninEquivalent(a.vth, a.rth);
  const steps = commonSteps(a);

  if (a.shortCircuit !== undefined) {
    const isc = a.shortCircuit.current;
    steps.push({
      id: 'isc-check',
      kind: 'check',
      title: 'Cross-check with the short-circuit current',
      text: `As a check, short the terminals together. The current is I_sc = ${textQuantity(isc, 'A')}. Then V_th / I_sc = ${a.rth === 0 ? 'undefined' : textQuantity(a.vth / isc, 'Ω')}, which should equal R_th.`,
      latex: [
        `I_{sc} = ${texQuantity(isc, 'A')}`,
        `\\frac{V_{th}}{I_{sc}} = ${isc === 0 ? '\\text{undefined}' : texQuantity(a.vth / isc, 'Ω')}`,
      ],
      circuit: a.shortCircuit.circuit,
    });
  }

  steps.push({
    id: 'equivalent',
    kind: 'transform',
    title: 'Draw the Thevenin equivalent',
    text: `The network, seen from a and b, behaves like a ${textQuantity(a.vth, 'V')} source in series with ${textQuantity(a.rth, 'Ω')}.`,
    latex: [`V_{th} = ${texQuantity(a.vth, 'V')} \\qquad R_{th} = ${texQuantity(a.rth, 'Ω')}`],
    circuit: equivalent,
  });

  const answer: Record<string, Quantity> = { Vth: q(a.vth, 'V'), Rth: q(a.rth, 'Ω') };
  if (a.shortCircuit !== undefined) answer['In'] = q(a.shortCircuit.current, 'A');

  if (a.load !== undefined) {
    const total = a.rth + a.load.resistance;
    if (Math.abs(total) > 1e-12 * Math.max(Math.abs(a.rth), a.load.resistance)) {
      const il = a.vth / total;
      const vl = il * a.load.resistance;
      const pl = il * il * a.load.resistance;
      answer['IL'] = q(il, 'A');
      answer['VL'] = q(vl, 'V');
      answer['PL'] = q(pl, 'W');
      steps.push({
        id: 'load',
        kind: 'substitute',
        title: `Reconnect ${a.load.id}`,
        text: `Connect the load R_L = ${textQuantity(a.load.resistance, 'Ω')} back to the equivalent. The load current is I_L = V_th / (R_th + R_L) = ${textQuantity(il, 'A')}, the load voltage is V_L = I_L × R_L = ${textQuantity(vl, 'V')}, and the load power is ${textQuantity(pl, 'W')}.`,
        latex: [
          `I_L = \\frac{V_{th}}{R_{th} + R_L} = \\frac{${texQuantity(a.vth, 'V')}}{${texQuantity(a.rth, 'Ω')} + ${texQuantity(a.load.resistance, 'Ω')}} = ${texQuantity(il, 'A')}`,
          `V_L = I_L R_L = ${texQuantity(vl, 'V')}`,
        ],
        answer: { quantity: q(il, 'A'), relTol: 1e-3 },
      });
    } else {
      steps.push({
        id: 'load',
        kind: 'note',
        title: `Reconnect ${a.load.id}`,
        text: 'R_th + R_L is zero, so the load current is not finite.',
      });
    }
  }

  const report = makeReport([...a.checks, ...checkEquivalentCircuit(a, equivalent, 'Thevenin')]);
  steps.push(checkStep(report));

  return {
    status: 'ok',
    theorem: 'thevenin',
    theory: {
      summary:
        "Thevenin's theorem: any linear two-terminal network can be replaced, as seen from its terminals, by one voltage source V_th in series with one resistance R_th. V_th is the open-circuit voltage. R_th is the resistance seen into the terminals with the independent sources switched off.",
      formulasLatex: [
        'V_{th} = V_{oc}',
        'R_{th} = \\frac{V_{test}}{I_{test}}',
        'I_L = \\frac{V_{th}}{R_{th} + R_L}',
      ],
    },
    interpretation: `Seen from terminals a and b, the circuit is equivalent to ${textQuantity(a.vth, 'V')} in series with ${textQuantity(a.rth, 'Ω')}.`,
    steps,
    answer,
    equivalent,
    verification: report,
    diagnostics: [],
    engineVersion: ENGINE_VERSION,
  };
}

/** Norton's theorem. Needs a finite short-circuit current, so the resistance must not be zero. */
export function solveNorton(circuit: Circuit, port: PortSpec): TheoremResult {
  const outcome = analysePort(circuit, port);
  if (!outcome.ok) return refused('norton', outcome);
  const a = outcome.analysis;

  if (a.shortCircuit === undefined) {
    const reason = `${a.noShortCircuitReason ?? 'The short-circuit current does not exist.'} Use the Thevenin equivalent instead.`;
    return {
      status: 'not_applicable',
      theorem: 'norton',
      reasons: [reason],
      diagnostics: [{ code: 'E_THEOREM_NOT_APPLICABLE', severity: 'error', message: reason }],
      engineVersion: ENGINE_VERSION,
    };
  }

  const inorton = a.shortCircuit.current;
  const equivalent = nortonEquivalent(inorton, a.rth);
  const steps = commonSteps(a);

  steps.push({
    id: 'isc',
    kind: 'solve',
    title: 'Short-circuit current In',
    text: `Put a short circuit across the terminals, with all sources on. The current through the short, from a to b, is I_n = ${textQuantity(inorton, 'A')}.`,
    latex: [`I_n = I_{sc} = ${texQuantity(inorton, 'A')}`],
    circuit: a.shortCircuit.circuit,
    answer: { quantity: q(inorton, 'A'), relTol: 1e-3 },
  });

  steps.push({
    id: 'equivalent',
    kind: 'transform',
    title: 'Draw the Norton equivalent',
    text: `The network, seen from a and b, behaves like a ${textQuantity(inorton, 'A')} current source in parallel with ${textQuantity(a.rth, 'Ω')}.`,
    latex: [`I_n = ${texQuantity(inorton, 'A')} \\qquad R_n = R_{th} = ${texQuantity(a.rth, 'Ω')}`],
    circuit: equivalent,
  });

  steps.push({
    id: 'relationship',
    kind: 'check',
    title: 'Relationship to the Thevenin equivalent',
    text: `The two equivalents must agree: V_th = I_n × R_n = ${textQuantity(inorton, 'A')} × ${textQuantity(a.rth, 'Ω')} = ${textQuantity(inorton * a.rth, 'V')}, and the open-circuit voltage found earlier is ${textQuantity(a.vth, 'V')}.`,
    latex: [`V_{th} = I_n R_n = ${texQuantity(inorton * a.rth, 'V')}`],
  });

  const answer: Record<string, Quantity> = {
    In: q(inorton, 'A'),
    Rn: q(a.rth, 'Ω'),
    Vth: q(a.vth, 'V'),
  };
  if (a.load !== undefined) {
    const total = a.rth + a.load.resistance;
    if (Math.abs(total) > 1e-12 * Math.max(Math.abs(a.rth), a.load.resistance)) {
      const il = (inorton * a.rth) / total; // current divider between Rn and RL
      const vl = il * a.load.resistance;
      answer['IL'] = q(il, 'A');
      answer['VL'] = q(vl, 'V');
      steps.push({
        id: 'load',
        kind: 'substitute',
        title: `Reconnect ${a.load.id}`,
        text: `The load R_L = ${textQuantity(a.load.resistance, 'Ω')} shares the current I_n with R_n. By the current divider rule, I_L = I_n × R_n / (R_n + R_L) = ${textQuantity(il, 'A')}, so V_L = ${textQuantity(vl, 'V')}.`,
        latex: [
          `I_L = I_n \\frac{R_n}{R_n + R_L} = ${texQuantity(il, 'A')}`,
          `V_L = I_L R_L = ${texQuantity(vl, 'V')}`,
        ],
        answer: { quantity: q(il, 'A'), relTol: 1e-3 },
      });
    }
  }

  const report = makeReport([...a.checks, ...checkEquivalentCircuit(a, equivalent, 'Norton')]);
  steps.push(checkStep(report));

  return {
    status: 'ok',
    theorem: 'norton',
    theory: {
      summary:
        "Norton's theorem: any linear two-terminal network can be replaced, as seen from its terminals, by one current source I_n in parallel with one resistance R_n. I_n is the short-circuit current. R_n equals the Thevenin resistance, and V_th = I_n R_n.",
      formulasLatex: ['I_n = I_{sc}', 'R_n = R_{th}', 'V_{th} = I_n R_n'],
    },
    interpretation: `Seen from terminals a and b, the circuit is equivalent to ${textQuantity(inorton, 'A')} in parallel with ${textQuantity(a.rth, 'Ω')}.`,
    steps,
    answer,
    equivalent,
    verification: report,
    diagnostics: [],
    engineVersion: ENGINE_VERSION,
  };
}

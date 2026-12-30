import type { Circuit, Element, NodeId } from '../compile/circuit.ts';
import { GROUND_NODE } from '../compile/circuit.ts';
import type { Diagnostic } from '../diagnostics/diagnostics.ts';
import type { DCSolved } from '../analysis/types.ts';
import { companions, controlVoltages, isNonlinear } from './devices.ts';
import { solveOperatingPoint } from './newton.ts';

/**
 * The small-signal circuit of a circuit with nonlinear devices (docs/SIMULATION_ENGINE.md section 4.3).
 *
 * A device at its operating point responds to a small change of its terminal voltages by the change of its currents that
 * its Jacobian gives: i = J v. That is a set of voltage-controlled current sources, the "companions" of Newton's method
 * without the current sources that carry the operating current. The AC solver treats a DC source as zero, so the bias
 * supplies drop out by themselves, and what is left is the linear circuit that a signal sees: the incremental resistance
 * of a diode (r = n V_T / I), the transconductance of a transistor (g_m = I_C / V_T), the output conductance of a MOSFET.
 *
 * The operating point is found first by `solveOperatingPoint`. If that does not converge there is no small-signal circuit
 * and the failure is returned as it is.
 */

export type SmallSignal =
  | { ok: true; circuit: Circuit; operatingPoint: DCSolved | undefined }
  | { ok: false; diagnostics: Diagnostic[] };

export function smallSignalCircuit(circuit: Circuit): SmallSignal {
  if (!circuit.elements.some(isNonlinear)) {
    return { ok: true, circuit, operatingPoint: undefined };
  }
  const op = solveOperatingPoint(circuit);
  if (op.status !== 'ok') return { ok: false, diagnostics: op.diagnostics };
  const volt = (node: NodeId): number => (node === GROUND_NODE ? 0 : (op.nodeVoltages[node] ?? 0));
  const elements: Element[] = circuit.elements.flatMap((element) =>
    isNonlinear(element)
      ? companions(element, controlVoltages(element, volt)).filter((e) => e.type !== 'dc_current')
      : [element],
  );
  return { ok: true, circuit: { ...circuit, elements }, operatingPoint: op };
}

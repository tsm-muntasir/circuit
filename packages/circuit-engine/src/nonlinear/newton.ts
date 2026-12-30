import { GROUND_NODE } from '../compile/circuit.ts';
import type { Circuit, Element, ElementId, NodeId } from '../compile/circuit.ts';
import { createDiagnostic } from '../diagnostics/diagnostics.ts';
import type { Diagnostic } from '../diagnostics/diagnostics.ts';
import { solveDC } from '../analysis/dc.ts';
import { checkDcStructure } from '../structure/dc.ts';
import type { DCResult, DCSolved, ElementResult } from '../analysis/types.ts';
import { NOISE_FLOOR, checkRelative, makeReport } from '../verify/report.ts';
import type { VerificationCheck } from '../verify/report.ts';
import { ENGINE_VERSION } from '../version.ts';
import {
  THERMAL_VOLTAGE,
  companions,
  controlVoltages,
  criticalVoltage,
  deviceCurrents,
  deviceTerminals,
  isNonlinear,
  overdriven,
  skeleton,
} from './devices.ts';

/**
 * Newton-Raphson for circuits with nonlinear devices (docs/virtual-lab/04 section 7.2).
 *
 * Each iteration replaces every device by the linear elements that behave like it at the present voltages
 * (`companions`) and solves the linear circuit with the engine's own DC solver. The step of a junction voltage is limited
 * (SPICE's `pnjlim`, `fetlim` and `limvds`), so that the exponential cannot throw the iterate out of reach. When plain
 * Newton does not converge, it is tried again with a conductance from every node to ground that is taken away in
 * stages (gmin stepping), and then with the sources brought up from zero (source stepping). The answer is never made up:
 * when none of them converges the result says so and names the node that moved most.
 *
 * "Verified" means the nonlinear equations hold, not that the last linearisation does (section 7.4): the devices are
 * replaced by current sources holding their exact currents at the final voltages, the linear circuit around them is
 * solved and checked as any other, and the voltages it gives must be those the iteration ended at.
 */

export interface NewtonOptions {
  /** Relative tolerance on a node voltage between iterations. */
  reltol?: number;
  /** Absolute tolerance on a node voltage, in volts. */
  vntol?: number;
  maxIterations?: number;
  /**
   * Check the structure of the circuit (a floating part, a loop of sources, a cut-set of current sources) before iterating,
   * with each device standing for its junctions as a resistance. Default `true`. A bench leaves it out, because a part with
   * its inputs left open is a normal thing on a bench and is read as 0 V through the conductance that every node has.
   */
  checkStructure?: boolean;
}

export const NEWTON_DEFAULTS = {
  reltol: 1e-6,
  vntol: 1e-6,
  maxIterations: 100,
  checkStructure: true,
} as const;
/** The conductance from every node to ground that the final solution keeps, as SPICE does. */
export const GMIN = 1e-12;
const GMIN_STAGES = [1e-3, 1e-4, 1e-5, 1e-6, 1e-7, 1e-8, 1e-9, 1e-10, 1e-11, GMIN];
const SOURCE_STAGES = [0.02, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];

export type NewtonMethod = 'newton' | 'gmin-stepping' | 'source-stepping';

export interface NewtonInfo {
  method: NewtonMethod;
  /** The iterations of the last stage, which is the one that reached the answer. */
  iterations: number;
  /** The iterations of every stage it took to get there. */
  totalIterations: number;
}

export interface NonlinearSolved extends DCSolved {
  newton: NewtonInfo;
}

// ---------------------------------------------------------------------------------------------------------------
// Limiting

/** SPICE's `pnjlim`: the junction voltage moves no more than the exponential can follow. */
export function pnjlim(vnew: number, vold: number, vt: number, vcrit: number): number {
  if (vnew > vcrit && Math.abs(vnew - vold) > vt + vt) {
    if (vold > 0) {
      const arg = 1 + (vnew - vold) / vt;
      return arg > 0 ? vold + vt * Math.log(arg) : vcrit;
    }
    return vt * Math.log(vnew / vt);
  }
  if (vnew < 0) {
    const arg = vold > 0 ? -vold - 1 : 2 * vold - 1;
    if (vnew < arg) return arg;
  }
  return vnew;
}

/** SPICE's `fetlim`: the gate-source voltage of a MOSFET moves through its threshold in steps. */
export function fetlim(vnew: number, vold: number, vto: number): number {
  const vtsthi = Math.abs(2 * (vold - vto)) + 2;
  const vtstlo = vtsthi / 2 + 2;
  const vtox = vto + 3.5;
  const delv = vnew - vold;
  let out = vnew;
  if (vold >= vto) {
    if (vold >= vtox) {
      if (delv <= 0) {
        if (vnew >= vtox) {
          if (-delv > vtstlo) out = vold - vtstlo;
        } else out = Math.max(vnew, vto + 2);
      } else if (delv >= vtsthi) out = vold + vtsthi;
    } else if (delv <= 0) out = Math.max(vnew, vto - 0.5);
    else out = Math.min(vnew, vto + 4);
  } else if (delv <= 0) {
    if (-delv > vtsthi) out = vold - vtsthi;
  } else {
    const vtemp = vto + 0.5;
    if (vnew <= vtemp) {
      if (delv > vtstlo) out = vold + vtstlo;
    } else out = vtemp;
  }
  return out;
}

/** SPICE's `limvds`. */
export function limvds(vnew: number, vold: number): number {
  if (vold >= 3.5) {
    if (vnew > vold) return Math.min(vnew, 3 * vold + 2);
    if (vnew < 3.5) return Math.max(vnew, 2);
    return vnew;
  }
  return vnew > vold ? Math.min(vnew, 4) : Math.max(vnew, -0.5);
}

/** The controlling voltages a device is linearised at: where the iteration wants to go, limited from where it was. */
export function limitControls(
  element: Element,
  proposed: readonly number[],
  previous: readonly number[],
): number[] {
  switch (element.type) {
    case 'diode':
    case 'zener':
    case 'led': {
      const vt =
        ((element.params['emissionCoefficient'] as number | undefined) ?? 1) * THERMAL_VOLTAGE;
      return [pnjlim(proposed[0]!, previous[0]!, vt, criticalVoltage(element))];
    }
    case 'bjt_npn':
    case 'bjt_pnp': {
      const sign = element.type === 'bjt_npn' ? 1 : -1;
      const vcrit = criticalVoltage(element);
      return proposed.map(
        (v, i) => sign * pnjlim(sign * v, sign * previous[i]!, THERMAL_VOLTAGE, vcrit),
      );
    }
    default: {
      const sign = element.type === 'mosfet_n' ? 1 : -1;
      const vto = (element.params['thresholdVoltage'] as number | undefined) ?? 1;
      return [
        sign * fetlim(sign * proposed[0]!, sign * previous[0]!, vto),
        sign * limvds(sign * proposed[1]!, sign * previous[1]!),
      ];
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// One stage of Newton

type Voltages = Map<NodeId, number>;

interface Stage {
  ok: boolean;
  voltages: Voltages;
  iterations: number;
  /** When not converged: the node that moved most in the last iteration, and how far. */
  worst?: { node: NodeId; step: number };
  /** The linearisation points of the devices at the end. */
  controls: Map<ElementId, number[]>;
  diagnostics?: Diagnostic[];
}

function scaled(element: Element, alpha: number): Element {
  if (alpha === 1) return element;
  switch (element.type) {
    case 'dc_voltage':
      return {
        ...element,
        params: { ...element.params, voltage: (element.params['voltage'] as number) * alpha },
      };
    case 'dc_current':
      return {
        ...element,
        params: { ...element.params, current: (element.params['current'] as number) * alpha },
      };
    case 'ac_voltage':
    case 'ac_current':
      return {
        ...element,
        params: {
          ...element.params,
          dcOffset: ((element.params['dcOffset'] as number | undefined) ?? 0) * alpha,
        },
      };
    default:
      return element;
  }
}

function gminElements(circuit: Circuit, gmin: number): Element[] {
  return circuit.nodes
    .filter((n) => n !== GROUND_NODE)
    .map((n) => ({
      id: `gmin#${n}`,
      type: 'resistor',
      nodes: { A: n, B: GROUND_NODE },
      params: { resistance: 1 / gmin },
    }));
}

function stage(
  circuit: Circuit,
  linear: readonly Element[],
  devices: readonly Element[],
  gmin: number,
  alpha: number,
  start: Voltages,
  startControls: Map<ElementId, number[]> | undefined,
  options: Required<NewtonOptions>,
): Stage {
  let voltages = start;
  const controls = new Map<ElementId, number[]>(startControls ?? []);
  const volt = (map: Voltages) => (node: NodeId) =>
    node === GROUND_NODE ? 0 : (map.get(node) ?? 0);
  const base = [...linear.map((e) => scaled(e, alpha)), ...gminElements(circuit, gmin)];
  let worst: Stage['worst'];
  for (let iteration = 1; iteration <= options.maxIterations; iteration += 1) {
    const companionElements: Element[] = [];
    for (const device of devices) {
      const proposed = controlVoltages(device, volt(voltages));
      const limited = limitControls(device, proposed, controls.get(device.id) ?? proposed);
      controls.set(device.id, limited);
      companionElements.push(...companions(device, limited));
    }
    const solved = solveDC(
      { ...circuit, elements: [...base, ...companionElements] },
      { check: false },
    );
    if (solved.status !== 'ok') {
      return {
        ok: false,
        voltages,
        iterations: iteration,
        controls,
        diagnostics: solved.diagnostics,
      };
    }
    const next: Voltages = new Map();
    let converged = true;
    worst = undefined;
    let largest = -1;
    for (const node of circuit.nodes) {
      if (node === GROUND_NODE) continue;
      const vn = solved.nodeVoltages[node] ?? 0;
      const vo = voltages.get(node) ?? 0;
      next.set(node, vn);
      const step = Math.abs(vn - vo);
      if (step > options.reltol * Math.max(Math.abs(vn), Math.abs(vo)) + options.vntol)
        converged = false;
      if (step > largest) {
        largest = step;
        worst = { node, step };
      }
    }
    // The devices were linearised at the limited voltages. They are the answer only if the answer is where they were.
    for (const device of devices) {
      const at = controlVoltages(device, volt(next));
      const used = controls.get(device.id)!;
      for (const [k, v] of at.entries()) {
        if (Math.abs(v - used[k]!) > options.reltol * Math.abs(v) + options.vntol)
          converged = false;
      }
    }
    voltages = next;
    if (converged) return { ok: true, voltages, iterations: iteration, controls };
  }
  return {
    ok: false,
    voltages,
    iterations: options.maxIterations,
    ...(worst && { worst }),
    controls,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// The operating point

function failedResult(diagnostics: Diagnostic[]): DCResult {
  return { status: 'failed', diagnostics, engineVersion: ENGINE_VERSION };
}

/**
 * The DC operating point of a circuit with or without nonlinear devices. A circuit without them is solved by the
 * linear solver, unchanged.
 */
export function solveOperatingPoint(circuit: Circuit, options: NewtonOptions = {}): DCResult {
  const devices = circuit.elements.filter(isNonlinear);
  if (devices.length === 0) return solveDC(circuit);
  // The conductance to ground that the iteration puts on every node would hide a part with no connection to the rest, as a
  // node at 0 V. So the structure is checked first, with each device standing for its junctions as a resistance: a floating
  // part, a loop of sources or a cut-set of current sources is reported as such, as the linear solver reports it.
  const o: Required<NewtonOptions> = { ...NEWTON_DEFAULTS, ...options };
  if (o.checkStructure) {
    const structural = checkDcStructure({
      ...circuit,
      elements: circuit.elements.flatMap((e) => (isNonlinear(e) ? skeleton(e) : [e])),
    });
    if (structural.length > 0) return failedResult(structural);
  }
  const linear = circuit.elements.filter((e) => !isNonlinear(e));

  let attempt = stage(circuit, linear, devices, GMIN, 1, new Map(), undefined, o);
  let method: NewtonMethod = 'newton';
  let total = attempt.iterations;

  if (!attempt.ok) {
    // gmin stepping: a conductance to ground at every node that is taken away a decade at a time.
    let voltages: Voltages = new Map();
    let controls: Map<ElementId, number[]> | undefined;
    let ok = true;
    let last: Stage | undefined;
    for (const gmin of GMIN_STAGES) {
      last = stage(circuit, linear, devices, gmin, 1, voltages, controls, o);
      total += last.iterations;
      if (!last.ok) {
        ok = false;
        break;
      }
      voltages = last.voltages;
      controls = last.controls;
    }
    if (ok && last !== undefined) {
      attempt = last;
      method = 'gmin-stepping';
    } else {
      // Source stepping: the sources come up from nearly nothing, each stage starting from the last.
      voltages = new Map();
      controls = undefined;
      ok = true;
      for (const alpha of SOURCE_STAGES) {
        last = stage(circuit, linear, devices, GMIN, alpha, voltages, controls, o);
        total += last.iterations;
        if (!last.ok) {
          ok = false;
          break;
        }
        voltages = last.voltages;
        controls = last.controls;
      }
      if (ok && last !== undefined) {
        attempt = last;
        method = 'source-stepping';
      } else {
        const worst = (last ?? attempt).worst;
        const where =
          worst === undefined
            ? ''
            : ` The node that was still moving is ${worst.node}, by ${worst.step.toExponential(2)} V in the last step.`;
        return failedResult([
          ...(attempt.diagnostics ?? []),
          createDiagnostic(
            'E_NO_CONVERGENCE',
            `The nonlinear solution did not settle after ${total} iterations, with plain Newton, gmin stepping and source stepping.${where}`,
            {
              elementIds: devices.map((d) => d.id),
              suggestion:
                'Look for a loop of devices with no resistance in it, a device with its junction driven by a source directly, or a part with no path to the rest of the circuit.',
            },
          ),
        ]);
      }
    }
  }

  // Two more iterations from the answer, so that what is reported is where Newton is, not where it stopped.
  let polished = attempt;
  for (let k = 0; k < 2; k += 1) {
    const next = stage(circuit, linear, devices, GMIN, 1, polished.voltages, polished.controls, {
      ...o,
      maxIterations: 1,
      reltol: 0,
      vntol: Infinity,
    });
    if (next.diagnostics !== undefined) break;
    polished = { ...next, ok: true };
  }
  return finish(
    circuit,
    linear,
    devices,
    polished.voltages,
    {
      method,
      iterations: attempt.iterations,
      totalIterations: total,
    },
    o,
  );
}

function finish(
  circuit: Circuit,
  linear: readonly Element[],
  devices: readonly Element[],
  voltages: Voltages,
  info: NewtonInfo,
  options: Required<NewtonOptions>,
): DCResult {
  const volt = (node: NodeId): number => (node === GROUND_NODE ? 0 : (voltages.get(node) ?? 0));
  const driven = devices.filter((d) => overdriven(d, controlVoltages(d, volt)));
  if (driven.length > 0) {
    return failedResult([
      createDiagnostic(
        'E_NO_CONVERGENCE',
        `${driven.map((d) => d.id).join(', ')} would carry a current beyond what its equation can give: its junction is driven by the circuit with nothing to limit the current.`,
        {
          elementIds: driven.map((d) => d.id),
          suggestion:
            'Put a resistance in series with it, or limit the current of the source that drives it.',
        },
      ),
    ]);
  }
  // The linear circuit that the devices are at the answer, and nothing else added. Its voltages are those of the answer.
  const held: Element[] = devices.flatMap((d) => companions(d, controlVoltages(d, volt)));
  const reference = solveDC({
    ...circuit,
    elements: [...linear, ...held, ...gminElements(circuit, GMIN)],
  });
  if (reference.status !== 'ok') return failedResult(reference.diagnostics);

  const nodeVoltages = reference.nodeVoltages;
  const solvedVolt = (node: NodeId): number => nodeVoltages[node] ?? 0;
  const elements: Record<ElementId, ElementResult> = {};
  for (const element of linear) elements[element.id] = reference.elements[element.id]!;
  let delivered = 0;
  let absorbed = 0;
  for (const device of devices) {
    // The currents are those of the device's own equations at the voltages of the answer, not those of the line it was replaced by.
    const currents = deviceCurrents(device, solvedVolt);
    const terminals = deviceTerminals(device.type);
    const terminalVoltages: Record<string, number> = {};
    let power = 0;
    for (const t of terminals) {
      terminalVoltages[t] = solvedVolt(device.nodes[t]!);
      power += terminalVoltages[t]! * (currents[t] ?? 0);
    }
    elements[device.id] = {
      id: device.id,
      type: device.type,
      terminalVoltages,
      terminalCurrents: currents,
      voltage: terminalVoltages[terminals[0]!]! - terminalVoltages[terminals[1]!]!,
      current: currents[terminals[0]!]!,
      power,
    };
  }
  let worstVoltage = 0;
  for (const node of circuit.nodes)
    worstVoltage = Math.max(
      worstVoltage,
      Math.abs(solvedVolt(node) - volt(node)) / Math.max(1, Math.abs(solvedVolt(node))),
    );
  for (const r of Object.values(elements)) {
    if (r.power < 0) delivered -= r.power;
    else absorbed += r.power;
  }

  // Kirchhoff's current law and the balance of power, with the devices' own equations in them (and the small conductances to
  // ground that the iteration kept, which are the part of the circuit that is not drawn).
  const every = [
    ...Object.values(elements),
    ...Object.values(reference.elements).filter((r) => r.id.startsWith('gmin#')),
  ];
  let largest = NOISE_FLOOR;
  for (const r of every)
    for (const i of Object.values(r.terminalCurrents)) largest = Math.max(largest, Math.abs(i));
  const noise = Math.max(NOISE_FLOOR, 1e-12 * largest);
  const sums = new Map<NodeId, { sum: number; scale: number }>();
  for (const r of every) {
    const element = circuit.elements.find((e) => e.id === r.id);
    for (const [terminal, current] of Object.entries(r.terminalCurrents)) {
      const node =
        element !== undefined
          ? element.nodes[terminal]!
          : terminal === 'A'
            ? r.id.slice('gmin#'.length)
            : GROUND_NODE;
      const entry = sums.get(node) ?? { sum: 0, scale: 0 };
      entry.sum += current;
      entry.scale += Math.abs(current);
      sums.set(node, entry);
    }
  }
  let worstKcl = 0;
  for (const [node, { sum, scale }] of sums) {
    if (node === GROUND_NODE) continue;
    worstKcl = Math.max(
      worstKcl,
      Math.abs(sum) <= noise || scale === 0 ? 0 : Math.abs(sum) / scale,
    );
  }
  let net = 0;
  let magnitude = 0;
  for (const r of every) {
    net += r.power;
    magnitude += Math.abs(r.power);
  }
  const powerError = Math.abs(net) / Math.max(magnitude, 1e-9);

  const checks: VerificationCheck[] = [
    checkRelative(
      'kcl',
      "Kirchhoff's current law holds at every node, with the currents of the devices from their own equations",
      worstKcl,
      1e-6,
    ),
    ...reference.verification.checks.filter(
      (c) => c.id === 'constraints' || c.id === 'residual' || c.id === 'condition',
    ),
    checkRelative(
      'power',
      'Power delivered equals power absorbed, with the devices from their own equations',
      powerError,
      1e-6,
    ),
    checkRelative(
      'newton',
      'The iteration ended where the equations are satisfied (change in node voltage, relative)',
      worstVoltage,
      Math.max(options.reltol, 1e-6) * 10,
    ),
  ];
  const report = makeReport(checks);
  const diagnostics: Diagnostic[] = [];
  if (!report.verified) {
    diagnostics.push(
      createDiagnostic(
        'W_ILL_CONDITIONED',
        `The result did not pass verification: ${report.checks
          .filter((c) => !c.passed)
          .map((c) => c.label)
          .join('; ')}.`,
        { suggestion: 'Treat the values as approximate.' },
      ),
    );
  }
  const solved: NonlinearSolved = {
    status: 'ok',
    nodeVoltages,
    elements,
    totals: { delivered, absorbed },
    verification: report,
    condition: reference.condition,
    diagnostics,
    engineVersion: ENGINE_VERSION,
    newton: info,
  };
  return solved;
}

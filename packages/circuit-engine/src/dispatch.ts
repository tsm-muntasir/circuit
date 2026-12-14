import { solveDC } from './analysis/dc.ts';
import type { Circuit, NodeId } from './compile/circuit.ts';
import { createDiagnostic } from './diagnostics/diagnostics.ts';
import { currentDivider, voltageDivider } from './fundamentals/dividers.ts';
import type { CurrentDividerInput, VoltageDividerInput } from './fundamentals/dividers.ts';
import { kclAtNode, kvlAroundLoop } from './fundamentals/kirchhoff.ts';
import { solveOhm } from './fundamentals/ohm.ts';
import type { OhmInput } from './fundamentals/ohm.ts';
import { energy, powerSummary, storedEnergy } from './fundamentals/power.ts';
import type { FundamentalResult } from './fundamentals/types.ts';
import { solveBranch, solveLoop, solveMesh } from './methods/cycleMethods.ts';
import { solveNodal } from './methods/nodal.ts';
import { equivalentResistance } from './methods/seriesParallel.ts';
import type { MethodResult, TwoTerminalPort } from './methods/types.ts';
import { solveCompensation } from './theorems/compensation.ts';
import type { CompensationRequest } from './theorems/compensation.ts';
import { solveMaxPower } from './theorems/maxPower.ts';
import { solveMillman } from './theorems/millman.ts';
import type { MillmanRequest } from './theorems/millman.ts';
import type { PortSpec } from './theorems/port.ts';
import { solveReciprocity } from './theorems/reciprocity.ts';
import type { ReciprocityRequest } from './theorems/reciprocity.ts';
import { solveSourceTransformation } from './theorems/sourceTransform.ts';
import type { SourceTransformRequest } from './theorems/sourceTransform.ts';
import { solveSubstitution } from './theorems/substitution.ts';
import type { SubstitutionRequest } from './theorems/substitution.ts';
import { solveSuperposition } from './theorems/superposition.ts';
import type { SuperpositionTarget } from './theorems/superposition.ts';
import { solveNorton, solveThevenin } from './theorems/thevenin.ts';
import type { TheoremResult } from './theorems/types.ts';
import { ENGINE_VERSION } from './version.ts';

/**
 * One entry point per kind of analysis, taking a plain request object. The API and the web app
 * call these, so a request that comes off the wire needs no other knowledge of the engine.
 */

export type TheoremRequest =
  | ({ theorem: 'thevenin' | 'norton' | 'max-power' } & PortSpec)
  | { theorem: 'superposition'; target?: SuperpositionTarget }
  | ({ theorem: 'source-transformation' } & SourceTransformRequest)
  | ({ theorem: 'millman' } & MillmanRequest)
  | ({ theorem: 'reciprocity' } & ReciprocityRequest)
  | ({ theorem: 'compensation' } & CompensationRequest)
  | ({ theorem: 'substitution' } & SubstitutionRequest);

export function solveTheorem(circuit: Circuit, request: TheoremRequest): TheoremResult {
  switch (request.theorem) {
    case 'thevenin':
      return solveThevenin(circuit, request);
    case 'norton':
      return solveNorton(circuit, request);
    case 'max-power':
      return solveMaxPower(circuit, request);
    case 'superposition':
      return solveSuperposition(circuit, request.target);
    case 'source-transformation':
      return solveSourceTransformation(circuit, request);
    case 'millman':
      return solveMillman(circuit, request);
    case 'reciprocity':
      return solveReciprocity(circuit, request);
    case 'compensation':
      return solveCompensation(circuit, request);
    case 'substitution':
      return solveSubstitution(circuit, request);
  }
}

export type MethodRequest =
  | { method: 'nodal' | 'mesh' | 'loop' | 'branch' }
  | ({ method: 'equivalent-resistance' } & TwoTerminalPort);

export function solveMethod(circuit: Circuit, request: MethodRequest): MethodResult {
  switch (request.method) {
    case 'nodal':
      return solveNodal(circuit);
    case 'mesh':
      return solveMesh(circuit);
    case 'loop':
      return solveLoop(circuit);
    case 'branch':
      return solveBranch(circuit);
    case 'equivalent-resistance':
      return equivalentResistance(circuit, request);
  }
}

export type FundamentalRequest =
  | ({ topic: 'ohm' } & OhmInput)
  | ({ topic: 'voltage-divider' } & VoltageDividerInput)
  | ({ topic: 'current-divider' } & CurrentDividerInput)
  | { topic: 'kcl'; node: NodeId }
  | { topic: 'kvl'; loop: readonly NodeId[] }
  | { topic: 'power' }
  | { topic: 'energy'; power: number; seconds: number }
  | { topic: 'energy'; stored: true };

/** Ohm's law, dividers and energy need no circuit. KCL, KVL, power and stored energy solve the given one first. */
export function solveFundamental(
  request: FundamentalRequest,
  circuit?: Circuit,
): FundamentalResult {
  switch (request.topic) {
    case 'ohm':
      return solveOhm(request);
    case 'voltage-divider':
      return voltageDivider(request);
    case 'current-divider':
      return currentDivider(request);
    case 'energy':
      if ('power' in request) return energy(request.power, request.seconds);
      break;
    default:
      break;
  }

  const topic = request.topic === 'energy' ? 'energy' : request.topic;
  if (circuit === undefined) {
    return {
      status: 'failed',
      topic,
      reasons: ['This calculation needs a circuit.'],
      diagnostics: [createDiagnostic('E_INVALID_VALUE', 'This calculation needs a circuit.')],
      engineVersion: ENGINE_VERSION,
    };
  }
  const solved = solveDC(circuit);
  if (solved.status === 'failed') {
    return {
      status: 'failed',
      topic,
      reasons: ['The circuit cannot be solved.'],
      diagnostics: solved.diagnostics,
      engineVersion: ENGINE_VERSION,
    };
  }
  switch (request.topic) {
    case 'kcl':
      return kclAtNode(circuit, solved, request.node);
    case 'kvl':
      return kvlAroundLoop(circuit, solved, request.loop);
    case 'power':
      return powerSummary(solved);
    default:
      return storedEnergy(circuit, solved);
  }
}

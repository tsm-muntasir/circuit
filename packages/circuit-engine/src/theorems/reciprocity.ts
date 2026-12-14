import { solveDC } from '../analysis/dc.ts';
import { isIndependentSource, sourceValue } from '../analysis/circuitOps.ts';
import type { Circuit, Element, ElementId } from '../compile/circuit.ts';
import { texQuantity, textQuantity } from '../trace/latex.ts';
import type { Step } from '../trace/types.ts';
import { NOISE_FLOOR, TOLERANCE, checkRelative, makeReport } from '../verify/report.ts';
import { ENGINE_VERSION } from '../version.ts';
import { refuseTheorem } from './refusal.ts';
import type { TheoremResult } from './types.ts';

export interface ReciprocityRequest {
  /** The single independent voltage source that excites the circuit. */
  sourceId: ElementId;
  /** A short-circuit element placed where the response current is measured (an ammeter). */
  ammeterId: ElementId;
}

/** Elements that behave the same in both directions. Dependent sources and op-amps do not. */
const BILATERAL = new Set([
  'resistor',
  'capacitor',
  'inductor',
  'short',
  'switch',
  'coupled_inductors',
  'dc_voltage',
  'ac_voltage',
  'dc_current',
  'ac_current',
]);

/**
 * Reciprocity theorem: in a linear circuit made only of bilateral elements, with one voltage
 * source E in one branch and an ammeter in another, moving the source to the ammeter's branch
 * (and the ammeter to the source's) gives the same ammeter reading.
 *
 * The source and the ammeter are exchanged keeping the same orientation: the ammeter reads the
 * current from its first terminal to its second, the source's positive terminal goes on the
 * ammeter's first terminal.
 */
export function solveReciprocity(circuit: Circuit, request: ReciprocityRequest): TheoremResult {
  const source = circuit.elements.find((e) => e.id === request.sourceId);
  const ammeter = circuit.elements.find((e) => e.id === request.ammeterId);
  const reasons: string[] = [];
  if (source === undefined) reasons.push(`The source "${request.sourceId}" does not exist.`);
  else if (source.type !== 'dc_voltage') reasons.push(`${source.id} must be a DC voltage source.`);
  if (ammeter === undefined) reasons.push(`The ammeter "${request.ammeterId}" does not exist.`);
  else if (ammeter.type !== 'short')
    reasons.push(
      `${ammeter.id} must be a short-circuit element, which acts as an ammeter. Place one where the response current should be measured.`,
    );
  if (reasons.length > 0 || source === undefined || ammeter === undefined)
    return refuseTheorem('reciprocity', 'not_applicable', reasons);

  for (const e of circuit.elements) {
    if (!BILATERAL.has(e.type)) {
      reasons.push(
        `${e.id} (${e.type}) is not a bilateral element. Dependent sources and amplifiers break reciprocity.`,
      );
    }
  }
  for (const e of circuit.elements) {
    if (e !== source && isIndependentSource(e) && sourceValue(e) !== 0) {
      reasons.push(
        `${e.id} is a second independent source. Reciprocity needs exactly one source in the circuit.`,
      );
    }
  }
  const volts = source.params['voltage'] as number;
  if (volts === 0) reasons.push(`${source.id} is 0 V, so there is no excitation.`);
  if (reasons.length > 0) return refuseTheorem('reciprocity', 'not_applicable', reasons);

  const original = solveDC(circuit);
  if (original.status === 'failed')
    return refuseTheorem(
      'reciprocity',
      'failed',
      ['The circuit cannot be solved.'],
      original.diagnostics,
    );
  const response = original.elements[ammeter.id]!.current;

  // Exchange: a short where the source was, the source where the ammeter was.
  const shortAtSource: Element = {
    id: source.id,
    type: 'short',
    nodes: { A: source.nodes['P']!, B: source.nodes['N']! },
    params: {},
  };
  const sourceAtAmmeter: Element = {
    id: ammeter.id,
    type: 'dc_voltage',
    nodes: { P: ammeter.nodes['A']!, N: ammeter.nodes['B']! },
    params: { voltage: volts },
  };
  const swapped: Circuit = {
    ...circuit,
    elements: circuit.elements.map((e) =>
      e === source ? shortAtSource : e === ammeter ? sourceAtAmmeter : e,
    ),
  };
  const after = solveDC(swapped);
  if (after.status === 'failed') {
    return refuseTheorem(
      'reciprocity',
      'failed',
      ['The circuit with the source and ammeter exchanged cannot be solved.'],
      after.diagnostics,
    );
  }
  const swappedResponse = after.elements[source.id]!.current;

  const scale = Math.max(Math.abs(response), Math.abs(swappedResponse));
  const difference = scale <= NOISE_FLOOR ? 0 : Math.abs(response - swappedResponse) / scale;
  const report = makeReport([
    checkRelative(
      'reciprocity.equal',
      'The ammeter reads the same after the source and ammeter are exchanged',
      difference,
      TOLERANCE.identity,
    ),
    checkRelative(
      'solves.verified',
      'Both solves used passed their own verification',
      original.verification.verified && after.verification.verified ? 0 : 1,
      0,
    ),
  ]);
  const transfer = response / volts;

  const steps: Step[] = [
    {
      id: 'setup',
      kind: 'identify',
      title: 'Source and ammeter',
      text: `${source.id} (${textQuantity(volts, 'V')}) excites the circuit. ${ammeter.id}, a short circuit, measures the response current from its first terminal to its second. All the parts are bilateral, and ${source.id} is the only source.`,
      highlight: { elementIds: [source.id, ammeter.id] },
      circuit,
    },
    {
      id: 'first',
      kind: 'solve',
      title: 'Response with the source in its place',
      text: `Solving the circuit, ${ammeter.id} carries ${textQuantity(response, 'A')}.`,
      latex: [`I_{${ammeter.id}} = ${texQuantity(response, 'A')}`],
      answer: { quantity: { value: response, unit: 'A' }, relTol: 1e-3 },
    },
    {
      id: 'swap',
      kind: 'transform',
      title: 'Exchange the source and the ammeter',
      text: `Put a short circuit where ${source.id} was, and put the ${textQuantity(volts, 'V')} source where ${ammeter.id} was, with its positive terminal on ${ammeter.id}'s first terminal. The new ammeter is at ${source.id}'s old position and reads in the direction the old source pushed.`,
      circuit: swapped,
    },
    {
      id: 'second',
      kind: 'solve',
      title: 'Response after the exchange',
      text: `Solving again, the ammeter now carries ${textQuantity(swappedResponse, 'A')}. It is the same as before: ${textQuantity(response, 'A')}.`,
      latex: [`I' = ${texQuantity(swappedResponse, 'A')} = I`],
      answer: { quantity: { value: swappedResponse, unit: 'A' }, relTol: 1e-3 },
    },
    {
      id: 'verification',
      kind: 'check',
      title: 'Verification',
      text: report.verified
        ? 'The two readings agree.'
        : `Verification FAILED: ${report.checks
            .filter((c) => !c.passed)
            .map((c) => c.label)
            .join('; ')}.`,
    },
  ];

  return {
    status: 'ok',
    theorem: 'reciprocity',
    theory: {
      summary:
        'Reciprocity theorem: in a linear circuit of bilateral elements with a single voltage source, the current an ammeter reads in one branch because of the source in another is unchanged when the source and ammeter swap places. Equivalently, the transfer conductance I/E is the same both ways.',
      formulasLatex: ['\\frac{I_2}{E_1} = \\frac{I_1}{E_2}'],
    },
    interpretation: `The transfer conductance between ${source.id} and ${ammeter.id} is ${textQuantity(transfer, 'S')} in both directions.`,
    steps,
    answer: {
      response: { value: response, unit: 'A' },
      exchanged: { value: swappedResponse, unit: 'A' },
      transferConductance: { value: transfer, unit: 'S' },
    },
    equivalent: swapped,
    verification: report,
    diagnostics: [],
    engineVersion: ENGINE_VERSION,
  };
}

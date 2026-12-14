import { solveDC } from '../analysis/dc.ts';
import { makeCurrentSource, makeResistor, makeVoltageSource } from '../analysis/circuitOps.ts';
import type { Circuit, Element, ElementId, NodeId } from '../compile/circuit.ts';
import { texQuantity, textQuantity } from '../trace/latex.ts';
import type { Quantity, Step } from '../trace/types.ts';
import { TOLERANCE, checkRelative, makeReport } from '../verify/report.ts';
import { ENGINE_VERSION } from '../version.ts';
import { DC_SUPPORTED_TYPES } from '../mna/assemble.ts';
import { freshNode, worstDifference } from './compare.ts';
import { refuseTheorem } from './refusal.ts';
import type { TheoremResult } from './types.ts';

export interface SourceTransformRequest {
  /** The independent source to transform: a voltage source with a series resistor, or a current source with a parallel one. */
  sourceId: ElementId;
  /** The resistor to pair with it. Needed only when more than one could be. */
  resistorId?: ElementId;
}

/** Number of element terminals attached to a node, counting every terminal of every element. */
function attachments(circuit: Circuit, node: NodeId): { element: Element; terminal: string }[] {
  return circuit.elements.flatMap((element) =>
    Object.entries(element.nodes)
      .filter(([, n]) => n === node)
      .map(([terminal]) => ({ element, terminal })),
  );
}

/**
 * Source transformation: a voltage source E in series with a resistor R is equivalent, to
 * everything else in the circuit, to a current source E/R in parallel with R, and the reverse.
 * The theorem concerns what the rest of the circuit sees. The current in and voltage across
 * the pair itself, and the power in them, are different after the change.
 */
export function solveSourceTransformation(
  circuit: Circuit,
  request: SourceTransformRequest,
): TheoremResult {
  const source = circuit.elements.find((e) => e.id === request.sourceId);
  if (source === undefined)
    return refuseTheorem('source-transformation', 'not_applicable', [
      `The source "${request.sourceId}" does not exist.`,
    ]);
  if (source.type !== 'dc_voltage' && source.type !== 'dc_current') {
    return refuseTheorem('source-transformation', 'not_applicable', [
      `${source.id} must be a DC voltage source or a DC current source.`,
    ]);
  }
  const nonlinear = circuit.elements.filter((e) => !DC_SUPPORTED_TYPES.has(e.type));
  if (nonlinear.length > 0) {
    return refuseTheorem(
      'source-transformation',
      'not_applicable',
      nonlinear.map((e) => `${e.id} (${e.type}) is not a linear element the solver supports.`),
    );
  }

  const original = solveDC(circuit);
  if (original.status === 'failed')
    return refuseTheorem(
      'source-transformation',
      'failed',
      ['The circuit cannot be solved.'],
      original.diagnostics,
    );

  const isVoltage = source.type === 'dc_voltage';
  const value = (source.params[isVoltage ? 'voltage' : 'current'] as number) ?? 0;
  const steps: Step[] = [];
  let transformed: Circuit;
  let removedNodes: NodeId[] = [];
  let resistor: Element;
  let answer: Record<string, Quantity>;
  let summary: string;

  if (isVoltage) {
    // Series: the source and a resistor share a node that has nothing else on it.
    const sides = (['P', 'N'] as const).flatMap((terminal) => {
      const mid = source.nodes[terminal]!;
      const here = attachments(circuit, mid);
      if (here.length !== 2) return [];
      const other = here.find((a) => !(a.element === source && a.terminal === terminal))!;
      return other.element.type === 'resistor' && other.element.id !== source.id
        ? [{ terminal, mid, resistor: other.element, resistorTerminal: other.terminal }]
        : [];
    });
    const candidates =
      request.resistorId === undefined
        ? sides
        : sides.filter((s) => s.resistor.id === request.resistorId);
    if (candidates.length === 0) {
      return refuseTheorem('source-transformation', 'not_applicable', [
        `${source.id} has no resistor in series with it. A series resistor must share a node with the source and nothing else may connect there.`,
      ]);
    }
    if (candidates.length > 1) {
      return refuseTheorem('source-transformation', 'not_applicable', [
        `${source.id} has a resistor on each side (${candidates.map((c) => c.resistor.id).join(', ')}). Say which one to use.`,
      ]);
    }
    const side = candidates[0]!;
    resistor = side.resistor;
    const r = resistor.params['resistance'] as number;
    const outerSource = source.nodes[side.terminal === 'P' ? 'N' : 'P']!;
    const outerResistor = resistor.nodes[side.resistorTerminal === 'A' ? 'B' : 'A']!;
    const amps = value / r;
    // Resistor on the P side: current flows from the source's N node to the resistor's far node. On the N side: from the far node to P.
    const norton =
      side.terminal === 'P'
        ? makeCurrentSource(source.id, outerSource, outerResistor, amps)
        : makeCurrentSource(source.id, outerResistor, outerSource, amps);
    const parallel = makeResistor(resistor.id, outerSource, outerResistor, r);
    transformed = {
      ...circuit,
      nodes: circuit.nodes.filter((n) => n !== side.mid),
      elements: [
        ...circuit.elements.filter((e) => e !== source && e !== resistor),
        norton,
        parallel,
      ],
    };
    removedNodes = [side.mid];
    answer = { I: { value: amps, unit: 'A' }, R: { value: r, unit: 'Ω' } };
    summary = `A ${textQuantity(value, 'V')} source in series with ${textQuantity(r, 'Ω')} becomes a ${textQuantity(amps, 'A')} current source in parallel with ${textQuantity(r, 'Ω')}.`;
    steps.push(
      {
        id: 'identify',
        kind: 'identify',
        title: 'Find the series pair',
        text: `${source.id} (${textQuantity(value, 'V')}) and ${resistor.id} (${textQuantity(r, 'Ω')}) share node ${side.mid}, and nothing else is connected there, so the same current flows through both: they are in series.`,
        highlight: { elementIds: [source.id, resistor.id], nodeIds: [side.mid] },
        circuit,
      },
      {
        id: 'convert',
        kind: 'solve',
        title: 'Convert to a current source',
        text: `The equivalent current source is I = E / R = ${textQuantity(value, 'V')} / ${textQuantity(r, 'Ω')} = ${textQuantity(amps, 'A')}, with ${resistor.id} now in parallel with it. The arrow points the way the voltage source would push current.`,
        latex: [
          `I = \\frac{E}{R} = \\frac{${texQuantity(value, 'V')}}{${texQuantity(r, 'Ω')}} = ${texQuantity(amps, 'A')}`,
        ],
        answer: { quantity: { value: amps, unit: 'A' }, relTol: 1e-3 },
      },
    );
  } else {
    // Parallel: a resistor across the same two nodes as the current source.
    const [a, b] = [source.nodes['A']!, source.nodes['B']!];
    const parallel = circuit.elements.filter(
      (e) =>
        e.type === 'resistor' &&
        ((e.nodes['A'] === a && e.nodes['B'] === b) || (e.nodes['A'] === b && e.nodes['B'] === a)),
    );
    const candidates =
      request.resistorId === undefined
        ? parallel
        : parallel.filter((e) => e.id === request.resistorId);
    if (candidates.length === 0) {
      return refuseTheorem('source-transformation', 'not_applicable', [
        `${source.id} has no resistor connected across the same two nodes.`,
      ]);
    }
    if (candidates.length > 1) {
      return refuseTheorem('source-transformation', 'not_applicable', [
        `${source.id} has several resistors across it (${candidates.map((c) => c.id).join(', ')}). Say which one to use, or combine them first.`,
      ]);
    }
    resistor = candidates[0]!;
    const r = resistor.params['resistance'] as number;
    const volts = value * r;
    const mid = freshNode(circuit, 'tx');
    const series = makeVoltageSource(source.id, mid, a, volts);
    const seriesResistor = makeResistor(resistor.id, mid, b, r);
    transformed = {
      ...circuit,
      nodes: [...circuit.nodes, mid],
      elements: [
        ...circuit.elements.filter((e) => e !== source && e !== resistor),
        series,
        seriesResistor,
      ],
    };
    removedNodes = [];
    answer = { E: { value: volts, unit: 'V' }, R: { value: r, unit: 'Ω' } };
    summary = `A ${textQuantity(value, 'A')} source in parallel with ${textQuantity(r, 'Ω')} becomes a ${textQuantity(volts, 'V')} voltage source in series with ${textQuantity(r, 'Ω')}.`;
    steps.push(
      {
        id: 'identify',
        kind: 'identify',
        title: 'Find the parallel pair',
        text: `${source.id} (${textQuantity(value, 'A')}) and ${resistor.id} (${textQuantity(r, 'Ω')}) are connected across the same two nodes, ${a} and ${b}: they are in parallel.`,
        highlight: { elementIds: [source.id, resistor.id], nodeIds: [a, b] },
        circuit,
      },
      {
        id: 'convert',
        kind: 'solve',
        title: 'Convert to a voltage source',
        text: `The equivalent voltage source is E = I × R = ${textQuantity(value, 'A')} × ${textQuantity(r, 'Ω')} = ${textQuantity(volts, 'V')}, with ${resistor.id} now in series with it. The positive terminal is on the side the current source pushes towards.`,
        latex: [
          `E = IR = ${texQuantity(value, 'A')} \\times ${texQuantity(r, 'Ω')} = ${texQuantity(volts, 'V')}`,
        ],
        answer: { quantity: { value: volts, unit: 'V' }, relTol: 1e-3 },
      },
    );
  }

  // A controlled source that depends on the pair cannot be transformed: what it senses disappears.
  const pair = new Set([source.id, resistor.id]);
  const dependent = circuit.elements.filter(
    (e) => e.control !== undefined && pair.has(e.control.elementId),
  );
  if (dependent.length > 0) {
    return refuseTheorem(
      'source-transformation',
      'not_applicable',
      dependent.map(
        (e) =>
          `${e.id} is controlled by the current in ${e.control!.elementId}, which is changed by the transformation.`,
      ),
    );
  }

  const after = solveDC(transformed);
  if (after.status === 'failed') {
    return refuseTheorem(
      'source-transformation',
      'failed',
      ['The transformed circuit cannot be solved.'],
      after.diagnostics,
    );
  }

  // Everything outside the pair must behave exactly as before.
  const keepNodes = circuit.nodes.filter((n) => !removedNodes.includes(n));
  const keepElements = circuit.elements.filter((e) => !pair.has(e.id)).map((e) => e.id);
  const diff = worstDifference(original, after, keepNodes, keepElements);
  const report = makeReport([
    checkRelative(
      'transform.node-voltages',
      'Every node outside the pair has the same voltage after the transformation',
      diff.voltage,
      TOLERANCE.identity,
    ),
    checkRelative(
      'transform.currents',
      'Every other element carries the same current after the transformation',
      diff.current,
      TOLERANCE.identity,
    ),
    checkRelative(
      'solves.verified',
      'Both solves used passed their own verification',
      original.verification.verified && after.verification.verified ? 0 : 1,
      0,
    ),
  ]);
  steps.push(
    {
      id: 'equivalent',
      kind: 'transform',
      title: 'Redraw the circuit',
      text: `Replace the pair. ${summary} The rest of the circuit cannot tell the difference.`,
      circuit: transformed,
    },
    {
      id: 'power',
      kind: 'note',
      title: 'What does not carry over',
      text: `The two circuits agree everywhere outside the pair. Inside it they differ: before, ${resistor.id} carried ${textQuantity(original.elements[resistor.id]!.current, 'A')} and absorbed ${textQuantity(original.elements[resistor.id]!.power, 'W')}. After, it carries ${textQuantity(after.elements[resistor.id]!.current, 'A')} and absorbs ${textQuantity(after.elements[resistor.id]!.power, 'W')}. So do not use the transformed circuit to find the power in the pair.`,
    },
    {
      id: 'verification',
      kind: 'check',
      title: 'Verification',
      text: report.verified
        ? 'Solving both circuits gives the same voltages and currents everywhere outside the pair.'
        : `Verification FAILED: ${report.checks
            .filter((c) => !c.passed)
            .map((c) => c.label)
            .join('; ')}.`,
    },
  );

  return {
    status: 'ok',
    theorem: 'source-transformation',
    theory: {
      summary:
        'Source transformation: a voltage source E in series with a resistance R is equivalent to a current source I = E / R in parallel with the same R, and the other way round. The two are the same to the rest of the circuit, but not inside the pair itself.',
      formulasLatex: ['I = \\frac{E}{R}', 'E = I R'],
    },
    interpretation: summary,
    steps,
    answer,
    equivalent: transformed,
    verification: report,
    diagnostics: [],
    engineVersion: ENGINE_VERSION,
  };
}

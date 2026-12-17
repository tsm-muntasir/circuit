import { compile, solveOperatingPoint } from '@eee/circuit-engine';
import type { Circuit, DCSolved, Element } from '@eee/circuit-engine';
import type { Fn } from './expr.ts';
import type { Experiment } from './types.ts';

/**
 * The reference of an experiment: the circuit as drawn, compiled by the engine into the ideal circuit that the
 * expected values are solved from (docs/virtual-lab/04 section 8.3). Expected values come from the same engine that
 * solves the student's bench, with ideal instruments and exact values, so a difference between what the student reads
 * and what is expected is a real effect (the meter loading the circuit, a tolerance, a contact) and not two methods.
 */

export interface Reference {
  circuit: Circuit;
  /** Terminal identity (`R1.A`) to the node it is on. */
  node: ReadonlyMap<string, string>;
}

const cache = new WeakMap<Experiment, Reference>();

export function referenceOf(experiment: Experiment): Reference {
  const known = cache.get(experiment);
  if (known !== undefined) return known;
  const compiled = compile(experiment.diagram);
  if (compiled.circuit === undefined) {
    throw new Error(
      `The circuit of ${experiment.slug} does not compile: ${compiled.diagnostics.map((d) => d.message).join(' ')}`,
    );
  }
  const node = new Map<string, string>();
  for (const element of compiled.circuit.elements) {
    for (const [terminal, at] of Object.entries(element.nodes))
      node.set(`${element.id}.${terminal}`, at);
  }
  const made = { circuit: compiled.circuit, node };
  cache.set(experiment, made);
  return made;
}

/** The value of an element that an experiment sets: a resistance, a voltage. */
export function primaryParam(element: Element): string | undefined {
  switch (element.type) {
    case 'resistor':
      return 'resistance';
    case 'dc_voltage':
      return 'voltage';
    case 'dc_current':
      return 'current';
    case 'capacitor':
      return 'capacitance';
    case 'inductor':
      return 'inductance';
    default:
      return undefined;
  }
}

/** The reference solved, with some elements set to other values: the supply that is set to 3 V for one reading. */
export function solveReference(
  experiment: Experiment,
  overrides: Readonly<Record<string, number>> = {},
): DCSolved {
  const { circuit } = referenceOf(experiment);
  const elements = circuit.elements.map((element) => {
    const value = overrides[element.id];
    const key = primaryParam(element);
    return value === undefined || key === undefined
      ? element
      : { ...element, params: { ...element.params, [key]: value } };
  });
  for (const id of Object.keys(overrides)) {
    if (!circuit.elements.some((e) => e.id === id))
      throw new Error(`${experiment.slug}: there is no ${id} in the circuit to set.`);
  }
  const solved = solveOperatingPoint({ ...circuit, elements });
  if (solved.status !== 'ok') {
    throw new Error(
      `The reference of ${experiment.slug} cannot be solved: ${solved.diagnostics.map((d) => d.message).join(' ')}`,
    );
  }
  return solved;
}

/** The functions an expected value can call. */
export function referenceFns(experiment: Experiment, solved: DCSolved): Record<string, Fn> {
  const { node } = referenceOf(experiment);
  const voltageAt = (terminal: string | number): number => {
    const at = node.get(String(terminal));
    if (at === undefined) throw new Error(`The reference has no terminal ${terminal}.`);
    return solved.nodeVoltages[at] ?? 0;
  };
  const element = (id: string | number) => {
    const found = solved.elements[String(id)];
    if (found === undefined) throw new Error(`The reference has no ${id}.`);
    return found;
  };
  return {
    /** The voltage of the first terminal above the second. */
    v: (a, b) => voltageAt(a) - voltageAt(b),
    /** The current that flows into the first terminal of an element and out of its second. */
    i: (id) => element(id).current,
    /** The resistance of a resistor, from its value in the circuit. */
    r: (id) => {
      const found = referenceOf(experiment).circuit.elements.find((e) => e.id === String(id));
      const value = found?.params['resistance'];
      if (typeof value !== 'number') throw new Error(`${id} is not a resistor.`);
      return value;
    },
    abs: (x) => Math.abs(Number(x)),
    sqrt: (x) => Math.sqrt(Number(x)),
    min: (a, b) => Math.min(Number(a), Number(b)),
    max: (a, b) => Math.max(Number(a), Number(b)),
  };
}

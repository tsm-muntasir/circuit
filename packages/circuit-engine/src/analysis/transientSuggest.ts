import type { Circuit, Element, ElementId } from '../compile/circuit.ts';
import { solveDC } from './dc.ts';
import {
  deactivateSources,
  makeCurrentSource,
  withElements,
  withoutElement,
} from './circuitOps.ts';

export interface TimeConstant {
  elementId: ElementId;
  /** R·C for a capacitor, L/R for an inductor, with R the resistance the part sees. */
  seconds: number;
}

export interface TransientSuggestion {
  timeStep: number;
  stopTime: number;
  timeConstants: TimeConstant[];
  /** Frequency of the AC sources, or `null` when there are none. */
  frequencyHz: number | null;
}

/**
 * Round down to 1, 2 or 5 times a power of ten, so suggestions read as round numbers. The value is first
 * snapped to 12 significant digits, so 1.9999999999999998e-5 (a division that came out one unit short) counts
 * as 2e-5, and powers of ten are built from text, because `10 ** -5` is not exact on every platform.
 */
function roundDown125(x: number): number {
  const snapped = Number(x.toPrecision(12));
  let exponent = Math.floor(Math.log10(snapped));
  if (Number(`1e${exponent}`) > snapped) exponent -= 1;
  else if (Number(`1e${exponent + 1}`) <= snapped) exponent += 1;
  const base = Number(`1e${exponent}`);
  const m = snapped / base;
  const nice = m >= 5 ? 5 : m >= 2 ? 2 : 1;
  return Number(`${nice}e${exponent}`);
}

/** The resistance seen across a part's terminals with every source off, other capacitors open and other inductors shorted. */
function resistanceSeenBy(
  circuit: Circuit,
  element: Element,
  a: string,
  b: string,
): number | undefined {
  const reduced = withElements(
    deactivateSources(withoutElement(circuit, element.id)),
    makeCurrentSource('ITEST', b, a, 1),
  );
  const solved = solveDC(reduced);
  if (solved.status !== 'ok') return undefined;
  const r = solved.nodeVoltages[a]! - solved.nodeVoltages[b]!;
  return Number.isFinite(r) && r > 0 ? r : undefined;
}

/**
 * A starting point for the time step and stop time, from the circuit's own time scales: the time constants of
 * its capacitors and inductors (each with the other parts of the circuit as it finds them at DC) and the
 * period of its AC sources. The step is a fiftieth of the shortest time constant or a hundredth of the
 * period, whichever is smaller; the run lasts five of the longest time constants or five periods.
 * These are estimates for a first run, not guarantees: the result of a run carries its own error estimate.
 * Returns `null` when the circuit has no time scale (no reactive parts and no AC source).
 */
export function suggestTransientSettings(circuit: Circuit): TransientSuggestion | null {
  const timeConstants: TimeConstant[] = [];
  for (const element of circuit.elements) {
    if (element.type === 'capacitor') {
      const r = resistanceSeenBy(circuit, element, element.nodes['A']!, element.nodes['B']!);
      if (r !== undefined)
        timeConstants.push({
          elementId: element.id,
          seconds: r * (element.params['capacitance'] as number),
        });
    } else if (element.type === 'inductor') {
      const r = resistanceSeenBy(circuit, element, element.nodes['A']!, element.nodes['B']!);
      if (r !== undefined)
        timeConstants.push({
          elementId: element.id,
          seconds: (element.params['inductance'] as number) / r,
        });
    }
  }
  const frequencies = circuit.elements
    .filter((e) => e.type === 'ac_voltage' || e.type === 'ac_current')
    .map((e) => e.params['frequency'] as number);
  const frequencyHz = frequencies.length > 0 ? Math.min(...frequencies) : null;
  if (timeConstants.length === 0 && frequencyHz === null) return null;

  let step = Infinity;
  let stop = 0;
  if (timeConstants.length > 0) {
    step = Math.min(...timeConstants.map((t) => t.seconds)) / 50;
    stop = 5 * Math.max(...timeConstants.map((t) => t.seconds));
  }
  if (frequencyHz !== null) {
    const fastest = Math.max(...frequencies);
    step = Math.min(step, 1 / (100 * fastest));
    stop = Math.max(stop, 5 / frequencyHz);
  }
  // Keep a first run affordable: at most 20000 steps.
  step = Math.max(step, stop / 20000);
  return { timeStep: roundDown125(step), stopTime: stop, timeConstants, frequencyHz };
}

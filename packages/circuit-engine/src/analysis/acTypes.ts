import type { ElementId, NodeId } from '../compile/circuit.ts';
import type { Complex } from '../complex/complex.ts';
import type { Diagnostic } from '../diagnostics/diagnostics.ts';
import type { ElementType } from '../model/elements.ts';
import type { VerificationReport } from '../verify/report.ts';

/**
 * Phasors are PEAK values: v(t) = Re{ V e^(jωt) }, so |V| is the amplitude and the rms value is |V| / √2.
 * Sign convention as in DC: a terminal current is the current INTO that terminal, and absorbed power
 * is positive, so a source that delivers power has negative P.
 */

/** Average and reactive power of one element, from S = ½ Σ V conj(I) over its terminals. */
export interface PhasorPower {
  /** Complex power absorbed, S = P + jQ, in VA. */
  complex: Complex;
  /** Average (real) power absorbed, in W. Negative when the element delivers power. */
  active: number;
  /** Reactive power absorbed, in var. Positive for an inductive load, negative for a capacitive one. */
  reactive: number;
  /** Apparent power |S|, in VA. */
  apparent: number;
  /** |P| / |S|, between 0 and 1, or `null` when there is no apparent power. Whether the element absorbs or delivers is the sign of `active`. */
  powerFactor: number | null;
}

export interface ACElementResult {
  id: ElementId;
  type: ElementType;
  /** Phasor voltage at each terminal, relative to ground. */
  terminalVoltages: Record<string, Complex>;
  /** Phasor current INTO each terminal. */
  terminalCurrents: Record<string, Complex>;
  /** Phasor voltage across the first two terminals, `V(first) - V(second)`. */
  voltage: Complex;
  /** Phasor current into the first terminal. */
  current: Complex;
  power: PhasorPower;
}

export interface ACSolved {
  status: 'ok';
  frequencyHz: number;
  /** Angular frequency, rad/s. */
  omega: number;
  nodeVoltages: Record<NodeId, Complex>;
  elements: Record<ElementId, ACElementResult>;
  totals: {
    /** Average power delivered by sources, W (a positive number). */
    activeDelivered: number;
    /** Average power absorbed, W. */
    activeAbsorbed: number;
    /** Reactive power absorbed by inductive parts, var. */
    reactiveAbsorbed: number;
    /** Reactive power supplied by capacitive parts and sources, var (a positive number). */
    reactiveSupplied: number;
  };
  verification: VerificationReport;
  condition: { value: number; exact: boolean };
  diagnostics: Diagnostic[];
  engineVersion: string;
}

export interface ACFailed {
  status: 'failed';
  diagnostics: Diagnostic[];
  engineVersion: string;
}

export type ACResult = ACSolved | ACFailed;

export interface ACOptions {
  /**
   * Analysis frequency in Hz. Optional when every AC source has the same frequency, which is then used.
   * When given, any source at another frequency is rejected (E_MIXED_FREQUENCY).
   */
  frequencyHz?: number;
}

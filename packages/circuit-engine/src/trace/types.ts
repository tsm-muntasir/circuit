import type { Circuit } from '../compile/circuit.ts';

/**
 * A solution is a list of steps, each with plain text, LaTeX and (where it helps) the
 * circuit being discussed. The UI, learning mode and reports all read the same list, so
 * every number shown to a student comes from the solver (docs/03 section 11).
 *
 * Text is English. User-facing strings move behind a translation layer in a later release.
 */

export interface Quantity {
  value: number;
  unit: string;
}

export type StepKind =
  'identify' | 'transform' | 'equation' | 'solve' | 'substitute' | 'result' | 'check' | 'note';

export interface Step {
  id: string;
  kind: StepKind;
  title: string;
  /** One or two sentences explaining what is done and why, with the numbers filled in. */
  text: string;
  /** Display-mode LaTeX lines, built from the same numbers as `text`. */
  latex?: string[];
  highlight?: { elementIds?: string[]; nodeIds?: string[] };
  /** The circuit this step is about, for drawing (for example the network with the load removed). */
  circuit?: Circuit;
  /** The value a student should find in this step. Learning mode compares their input with it. */
  answer?: { quantity: Quantity; relTol: number };
}

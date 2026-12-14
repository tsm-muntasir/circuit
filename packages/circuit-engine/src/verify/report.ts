/**
 * Verification of a result. A result is `verified` only when every check passes.
 * A failed check is shown to the user by name; it is never hidden (docs/03 section 12).
 */
export interface VerificationCheck {
  id: string;
  label: string;
  passed: boolean;
  /** The measured error, in the units described by the label (usually relative). */
  error: number;
  /** The largest error that still passes. */
  tolerance: number;
  /** Optional plain-language note, for example why a check was skipped. */
  note?: string;
}

export interface VerificationReport {
  verified: boolean;
  checks: VerificationCheck[];
}

/** Default tolerances. Relative, so they hold for any scale of circuit. */
export const TOLERANCE = {
  /** Kirchhoff's current law at each node, relative to the sum of current magnitudes there. */
  kcl: 1e-9,
  /** Voltage-defined elements satisfy their defining equation, relative to the largest voltage. */
  constraint: 1e-9,
  /** Total power is zero, relative to the sum of power magnitudes. */
  power: 1e-9,
  /** Linear system residual after one step of refinement. */
  residual: 1e-12,
  /** Theorem identities and equivalent-circuit comparisons. */
  identity: 1e-9,
  /** Largest scaled condition number for which a result is still called verified. */
  condition: 1e12,
} as const;

/** Currents below this many amperes (and voltages below this many volts) are treated as zero noise. */
export const NOISE_FLOOR = 1e-15;

export function checkRelative(
  id: string,
  label: string,
  error: number,
  tolerance: number,
  note?: string,
): VerificationCheck {
  const check: VerificationCheck = {
    id,
    label,
    passed: Number.isFinite(error) && error <= tolerance,
    error,
    tolerance,
  };
  if (note !== undefined) check.note = note;
  return check;
}

export function makeReport(checks: VerificationCheck[]): VerificationReport {
  return { verified: checks.every((c) => c.passed), checks };
}

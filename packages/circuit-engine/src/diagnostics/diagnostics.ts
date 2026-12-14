/**
 * Diagnostic codes shared by the engine, the API and the editor.
 * Prefix gives the severity: E_ error, W_ warning, I_ info.
 * Definitions: docs/03-circuit-engine.md sections 5 and 6.
 */
export const DIAGNOSTIC_CODES = [
  // Errors
  'E_INVALID_DOCUMENT',
  'E_INVALID_VALUE',
  'E_DUPLICATE_REF',
  'E_UNKNOWN_CONTROLLER',
  'E_SHORTED_SOURCE',
  'E_NO_GROUND',
  'E_UNSUPPORTED_ELEMENT',
  'E_FLOATING_NETWORK',
  'E_NO_DC_PATH',
  'E_VSOURCE_LOOP',
  'E_ISOURCE_CUTSET',
  'E_ZERO_DETERMINANT',
  'E_NO_CONVERGENCE',
  'E_METHOD_MISMATCH',
  'E_THEOREM_NOT_APPLICABLE',
  'E_LIMIT_EXCEEDED',
  'E_TIMEOUT',
  'E_MIXED_FREQUENCY',
  // Warnings
  'W_UNCONNECTED_TERMINAL',
  'W_DANGLING_NET',
  'W_NEAR_MISS',
  'W_SHORTED_ELEMENT',
  'W_ILL_CONDITIONED',
  // Info
  'I_CROSSING_NOT_CONNECTED',
] as const;

export type DiagnosticCode = (typeof DIAGNOSTIC_CODES)[number];
export type Severity = 'error' | 'warning' | 'info';

export interface Diagnostic {
  code: DiagnosticCode;
  severity: Severity;
  message: string;
  /** Engine element ids involved (the reference designator, for example `R1`). */
  elementIds?: string[];
  nodeIds?: string[];
  /** Schematic component ids involved, so the editor can highlight them. */
  componentIds?: string[];
  /** Schematic wires and junctions involved, so the editor can highlight them. */
  wireIds?: string[];
  junctionIds?: string[];
  suggestion?: string;
}

export function severityOf(code: DiagnosticCode): Severity {
  switch (code.charAt(0)) {
    case 'E':
      return 'error';
    case 'W':
      return 'warning';
    default:
      return 'info';
  }
}

type DiagnosticDetails = Omit<Diagnostic, 'code' | 'severity' | 'message'>;

/** Build a diagnostic. Severity always comes from the code, so the two cannot disagree. */
export function createDiagnostic(
  code: DiagnosticCode,
  message: string,
  details: DiagnosticDetails = {},
): Diagnostic {
  return { code, severity: severityOf(code), message, ...details };
}

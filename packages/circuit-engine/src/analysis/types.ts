import type { ElementId, NodeId } from '../compile/circuit.ts';
import type { Diagnostic } from '../diagnostics/diagnostics.ts';
import type { ElementType } from '../model/elements.ts';
import type { VerificationReport } from '../verify/report.ts';

/** What a solved element looks like. Sign convention: docs/03-circuit-engine.md section 2. */
export interface ElementResult {
  id: ElementId;
  type: ElementType;
  /** Voltage at each terminal, relative to ground. */
  terminalVoltages: Record<string, number>;
  /** Current flowing INTO each terminal. */
  terminalCurrents: Record<string, number>;
  /** Voltage across the first two terminals, `V(first) - V(second)`. */
  voltage: number;
  /** Current into the first terminal. */
  current: number;
  /** Power absorbed. Negative when the element delivers power. */
  power: number;
}

export interface DCSolved {
  status: 'ok';
  nodeVoltages: Record<NodeId, number>;
  elements: Record<ElementId, ElementResult>;
  totals: {
    /** Sum of the power delivered by sources (a positive number). */
    delivered: number;
    /** Sum of the power absorbed by everything that absorbs power. */
    absorbed: number;
  };
  verification: VerificationReport;
  /** Condition number of the scaled system, and whether it is exact or a lower bound. */
  condition: { value: number; exact: boolean };
  /** Warnings only. A failed solve is reported as `DCFailed`. */
  diagnostics: Diagnostic[];
  engineVersion: string;
}

export interface DCFailed {
  status: 'failed';
  diagnostics: Diagnostic[];
  engineVersion: string;
}

export type DCResult = DCSolved | DCFailed;

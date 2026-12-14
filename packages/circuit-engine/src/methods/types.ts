import type { Circuit, ElementId, NodeId } from '../compile/circuit.ts';
import type { Diagnostic } from '../diagnostics/diagnostics.ts';
import type { Quantity, Step } from '../trace/types.ts';
import type { VerificationReport } from '../verify/report.ts';

export type MethodId = 'nodal' | 'mesh' | 'loop' | 'branch' | 'equivalent-resistance';

/** One written equation, kept as data so the UI can show it and a test can check it. */
export interface EquationRecord {
  id: string;
  /** What kind of equation it is, for the heading shown to a student. */
  kind: 'kcl' | 'kvl' | 'constraint' | 'supernode' | 'supermesh' | 'definition';
  /** Plain-text description, for example "KCL at node n2". */
  label: string;
  latex: string;
}

export interface MethodSolved {
  status: 'ok';
  method: MethodId;
  theory: { summary: string; formulasLatex: string[] };
  steps: Step[];
  equations: EquationRecord[];
  /** The unknowns the method solved for, for example node voltages or mesh currents. */
  unknowns: Record<string, Quantity>;
  /** Named answers: the equivalent resistance, for instance. */
  answer: Record<string, Quantity>;
  nodeVoltages?: Record<NodeId, number>;
  elementCurrents?: Record<ElementId, number>;
  verification: VerificationReport;
  diagnostics: Diagnostic[];
  engineVersion: string;
}

export interface MethodRefused {
  /** `not_applicable`: the method cannot be used on this circuit. `failed`: it applies but did not work out. */
  status: 'not_applicable' | 'failed';
  method: MethodId;
  reasons: string[];
  diagnostics: Diagnostic[];
  engineVersion: string;
}

export type MethodResult = MethodSolved | MethodRefused;

export interface TwoTerminalPort {
  positive: NodeId;
  negative: NodeId;
}

export type { Circuit };

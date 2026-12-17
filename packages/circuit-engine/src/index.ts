/**
 * Public API of @eee/circuit-engine. Apps import only from here.
 * Phase 2: units, complex numbers, diagnostics, tolerances.
 * Phase 3: component catalog, schematic document model and commands, undo history, compile().
 * Phase 4: linear solver, MNA, structure checks, DC analysis with verification, and the Thevenin,
 * Norton, superposition, maximum power, source transformation, Millman, reciprocity, compensation and
 * substitution theorems; fundamentals; and the nodal, mesh, loop, branch-current and equivalent-resistance
 * methods.
 * Phase 5: complex linear solves, the complex MNA assembler, AC (phasor) analysis, frequency sweeps and
 * transient analysis, each with its own verification.
 */
export { ENGINE_VERSION } from './version.ts';
export * from './units/index.ts';
export * from './complex/index.ts';
export * from './diagnostics/index.ts';
export * from './verify/index.ts';
export * from './model/index.ts';
export * from './schematic/index.ts';
export * from './compile/index.ts';
export * from './linalg/index.ts';
export * from './mna/index.ts';
export * from './structure/index.ts';
export * from './analysis/index.ts';
export * from './nonlinear/index.ts';
export * from './trace/index.ts';
export * from './theorems/index.ts';
export * from './fundamentals/index.ts';
export * from './methods/index.ts';
export { solveFundamental, solveMethod, solveTheorem } from './dispatch.ts';
export type { FundamentalRequest, MethodRequest, TheoremRequest } from './dispatch.ts';
export * from './templates/index.ts';
export { DEFAULT_RELATIVE_TOLERANCE, answerText, markAnswer } from './marking/marking.ts';
export type { MarkInput, Marking } from './marking/marking.ts';

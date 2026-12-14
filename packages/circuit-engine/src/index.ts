/**
 * Public API of @eee/circuit-engine. Apps import only from here.
 * Phase 2: units, complex numbers, diagnostics, tolerances.
 * Phase 3: component catalog, schematic document model and commands, undo history, compile().
 * MNA and the solvers arrive in Phases 4 and 5.
 */
export { ENGINE_VERSION } from './version.ts';
export * from './units/index.ts';
export * from './complex/index.ts';
export * from './diagnostics/index.ts';
export * from './verify/index.ts';
export * from './model/index.ts';
export * from './schematic/index.ts';
export * from './compile/index.ts';

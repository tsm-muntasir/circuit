export { solveDC } from './dc.ts';
export type { DCFailed, DCResult, DCSolved, ElementResult } from './types.ts';
export {
  deactivateSources,
  isIndependentSource,
  makeCurrentSource,
  makeResistor,
  makeVoltageSource,
  sourceValue,
  withElements,
  withoutElement,
} from './circuitOps.ts';

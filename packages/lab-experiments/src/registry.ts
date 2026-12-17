import { colourCode } from './experiments/colour-code.ts';
import { diodeDrop } from './experiments/diode-drop.ts';
import { dividerLoading } from './experiments/divider-loading.ts';
import { zenerRegulator } from './experiments/zener-regulator.ts';
import { kclNode } from './experiments/kcl-node.ts';
import { ohmsLaw } from './experiments/ohms-law.ts';
import { parallelCircuit } from './experiments/parallel-circuit.ts';
import { seriesKvl } from './experiments/series-kvl.ts';
import { transistorBias } from './experiments/transistor-bias.ts';
import { wheatstoneBridge } from './experiments/wheatstone-bridge.ts';
import type { Experiment } from './types.ts';

/** The experiments, in the order they are offered. Adding one is adding a file and a line here. */
export const EXPERIMENTS: readonly Experiment[] = [
  ohmsLaw,
  colourCode,
  seriesKvl,
  parallelCircuit,
  dividerLoading,
  kclNode,
  wheatstoneBridge,
  diodeDrop,
  zenerRegulator,
  transistorBias,
];

export const findExperiment = (slug: string): Experiment | undefined =>
  EXPERIMENTS.find((e) => e.slug === slug);

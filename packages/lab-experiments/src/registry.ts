import { acVoltageMeasurement } from './experiments/ac-voltage-measurement.ts';
import { rcCircuit } from './experiments/rc-circuit.ts';
import { rlCircuit } from './experiments/rl-circuit.ts';
import { rlcResonance } from './experiments/rlc-resonance.ts';
import { halfWaveRectifier } from './experiments/half-wave-rectifier.ts';
import { fullWaveRectifier } from './experiments/full-wave-rectifier.ts';
import { bridgeRectifier } from './experiments/bridge-rectifier.ts';
import { capacitorFilter } from './experiments/capacitor-filter.ts';
import { diodeCharacteristics } from './experiments/diode-characteristics.ts';
import { zenerCharacteristics } from './experiments/zener-characteristics.ts';
import { zenerRegulation } from './experiments/zener-regulation.ts';
import { bjtCharacteristics } from './experiments/bjt-characteristics.ts';
import { regulatorCharacteristics } from './experiments/regulator-characteristics.ts';
import { opampInverting } from './experiments/opamp-inverting.ts';
import { opampNonInverting } from './experiments/opamp-non-inverting.ts';
import { opampIntegrator } from './experiments/opamp-integrator.ts';
import { ceAmplifier } from './experiments/ce-amplifier.ts';
import { logicGates } from './experiments/logic-gates.ts';
import { universalGates } from './experiments/universal-gates.ts';
import { fullAdder } from './experiments/full-adder.ts';
import { multiplexer } from './experiments/multiplexer.ts';
import { decoder } from './experiments/decoder.ts';
import { sevenSegment } from './experiments/seven-segment.ts';
import { flipFlop } from './experiments/flip-flop.ts';
import { shiftRegister } from './experiments/shift-register.ts';
import { opampDifferentiator } from './experiments/opamp-differentiator.ts';
import { binaryCounter } from './experiments/binary-counter.ts';
import { colourCode } from './experiments/colour-code.ts';
import { diodeDrop } from './experiments/diode-drop.ts';
import { dividerLoading } from './experiments/divider-loading.ts';
import { zenerRegulator } from './experiments/zener-regulator.ts';
import { halfAdder } from './experiments/half-adder.ts';
import { kclNode } from './experiments/kcl-node.ts';
import { nandTruthTable } from './experiments/nand-truth-table.ts';
import { nonInvertingAmplifier } from './experiments/non-inverting-amplifier.ts';
import { ohmsLaw } from './experiments/ohms-law.ts';
import { parallelCircuit } from './experiments/parallel-circuit.ts';
import { regulator7805 } from './experiments/regulator-7805.ts';
import { seriesKvl } from './experiments/series-kvl.ts';
import { toggleFlipFlop } from './experiments/toggle-flip-flop.ts';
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
  nandTruthTable,
  halfAdder,
  toggleFlipFlop,
  binaryCounter,
  regulator7805,
  nonInvertingAmplifier,
  acVoltageMeasurement,
  rcCircuit,
  rlCircuit,
  rlcResonance,
  halfWaveRectifier,
  fullWaveRectifier,
  bridgeRectifier,
  capacitorFilter,
  diodeCharacteristics,
  zenerCharacteristics,
  zenerRegulation,
  bjtCharacteristics,
  regulatorCharacteristics,
  opampInverting,
  opampNonInverting,
  opampIntegrator,
  opampDifferentiator,
  ceAmplifier,
  logicGates,
  universalGates,
  fullAdder,
  multiplexer,
  decoder,
  sevenSegment,
  flipFlop,
  shiftRegister,
];

export const findExperiment = (slug: string): Experiment | undefined =>
  EXPERIMENTS.find((e) => e.slug === slug);

import type { LogicDevice } from '../logic.ts';
import { CELL_7474, CELL_74164, CELL_7493, combCell, gateCell } from './cells.ts';
import type { CellSpec, GateKind } from './cells.ts';

/**
 * The parts that the bench had before the digital laboratory (the gates, the 7474, 7493, 74164 and the decoders, encoders and
 * multiplexers) as cells, so that the event-driven simulator runs them with the delays of their data sheets. The test of this
 * file holds each to what `logic.ts` says it does, for every input and for long random sequences of clocks.
 */
export function legacyCell(device: LogicDevice): CellSpec {
  switch (device.kind) {
    case 'cell':
      return device.cell;
    case 'gates':
      return gateCell(device.name, device.op as GateKind, device.units, device.supplyCurrent);
    case 'comb':
      return combCell(device.name, {
        pins: device.pins,
        vcc: device.vcc,
        gnd: device.gnd,
        inputs: device.inputs,
        outputs: device.outputs,
        supplyCurrent: device.supplyCurrent,
        fn: device.fn,
      });
    case 'dff':
      return CELL_7474;
    case 'counter':
      return CELL_7493;
    case 'shift':
      return CELL_74164;
  }
}

import { addComponent, addJunction, addWire } from './commands.ts';
import { createEmptyDocument } from './types.ts';
import type { Endpoint, Point, SchematicDocument } from './types.ts';
import type { ComponentType, ParamValue } from '../model/elements.ts';

/**
 * Example circuits for the "Open example" menu and for tests. They are built with the same
 * commands the editor uses, so they are valid by construction. Both appear in the golden
 * corpus (docs/07-roadmap-risks-testing.md section 3.3).
 */
export interface SampleDocument {
  doc: SchematicDocument;
  /** Component ids by short name, for tests. */
  ids: Record<string, string>;
}

class Sketch {
  doc: SchematicDocument;
  readonly ids: Record<string, string> = {};

  constructor(id: string, name: string) {
    this.doc = createEmptyDocument(id, name, '2026-01-01T00:00:00.000Z');
  }

  private apply<T extends object>(
    edit: ({ ok: true; doc: SchematicDocument } & T) | { ok: false; error: string },
  ): T {
    if (!edit.ok) throw new Error(`Sample circuit is invalid: ${edit.error}`);
    this.doc = edit.doc;
    return edit;
  }

  part(
    key: string,
    type: ComponentType,
    at: Point,
    params: Record<string, ParamValue> = {},
    rotation: 0 | 90 | 180 | 270 = 0,
  ): void {
    this.ids[key] = this.apply(addComponent(this.doc, { type, position: at, params, rotation })).id;
  }

  t(key: string, terminal: string): Endpoint {
    return { kind: 'terminal', componentId: this.ids[key]!, terminal };
  }

  junction(key: string, at: Point): Endpoint {
    const id = this.apply(addJunction(this.doc, at)).id;
    this.ids[key] = id;
    return { kind: 'junction', junctionId: id };
  }

  wire(from: Endpoint, to: Endpoint, waypoints: Point[] = []): void {
    this.apply(addWire(this.doc, from, to, waypoints));
  }
}

/** Golden case 1. V1 = 10 V, R1 = 1 kΩ, R2 = 2 kΩ. Expect V(n2) = 6.6667 V. */
export function createVoltageDividerDocument(): SampleDocument {
  const s = new Sketch('sample-divider', 'Voltage divider');
  s.part('v1', 'dc_voltage', { x: 100, y: 200 }, { voltage: 10 }, 90); // P (100,160)  N (100,240)
  s.part('r1', 'resistor', { x: 240, y: 120 }, { resistance: 1000 }); // A (200,120)  B (280,120)
  s.part('r2', 'resistor', { x: 360, y: 200 }, { resistance: 2000 }, 90); // A (360,160)  B (360,240)
  s.part('g1', 'ground', { x: 100, y: 320 });
  s.part('g2', 'ground', { x: 360, y: 320 });
  s.wire(s.t('v1', 'P'), s.t('r1', 'A'), [{ x: 100, y: 120 }]);
  s.wire(s.t('r1', 'B'), s.t('r2', 'A'), [{ x: 360, y: 120 }]);
  s.wire(s.t('r2', 'B'), s.t('g2', 'G'));
  s.wire(s.t('v1', 'N'), s.t('g1', 'G'));
  return { doc: s.doc, ids: s.ids };
}

/** Golden case 2. 12 V, R1 = 4 Ω in series with R2 = 6 Ω in parallel with R3 = 12 Ω. R_eq = 8 Ω, I = 1.5 A. */
export function createSeriesParallelDocument(): SampleDocument {
  const s = new Sketch('sample-series-parallel', 'Series-parallel network');
  s.part('v1', 'dc_voltage', { x: 100, y: 200 }, { voltage: 12 }, 90);
  s.part('r1', 'resistor', { x: 240, y: 120 }, { resistance: 4 });
  s.part('r2', 'resistor', { x: 360, y: 200 }, { resistance: 6 }, 90); // A (360,160)  B (360,240)
  s.part('r3', 'resistor', { x: 460, y: 200 }, { resistance: 12 }, 90); // A (460,160)  B (460,240)
  s.part('g1', 'ground', { x: 100, y: 320 });
  s.part('g2', 'ground', { x: 360, y: 320 });
  const top = s.junction('jTop', { x: 360, y: 120 });
  const bottom = s.junction('jBottom', { x: 360, y: 280 });
  s.wire(s.t('v1', 'P'), s.t('r1', 'A'), [{ x: 100, y: 120 }]);
  s.wire(s.t('r1', 'B'), top);
  s.wire(top, s.t('r2', 'A'));
  s.wire(top, s.t('r3', 'A'), [{ x: 460, y: 120 }]);
  s.wire(s.t('r2', 'B'), bottom);
  s.wire(s.t('r3', 'B'), bottom, [{ x: 460, y: 280 }]);
  s.wire(bottom, s.t('g2', 'G'), []);
  s.wire(s.t('v1', 'N'), s.t('g1', 'G'));
  return { doc: s.doc, ids: s.ids };
}

/**
 * Golden case 9. A series RLC circuit driven at its resonant frequency: V = 10 V peak, R = 100 Ω,
 * L = 100 mH, C = 10 µF at ω = 1000 rad/s. Z = 100 Ω, so I = 0.1 A peak in phase with the source,
 * V_L = 10 V at +90°, V_C = 10 V at -90°, and the power factor is 1.
 */
export function createSeriesRlcDocument(): SampleDocument {
  const s = new Sketch('sample-series-rlc', 'Series RLC at resonance');
  s.part(
    'v1',
    'ac_voltage',
    { x: 100, y: 200 },
    { amplitude: 10, frequency: 1000 / (2 * Math.PI), phase: 0 },
    90,
  );
  s.part('r1', 'resistor', { x: 240, y: 120 }, { resistance: 100 });
  s.part('l1', 'inductor', { x: 360, y: 120 }, { inductance: 0.1 });
  s.part('c1', 'capacitor', { x: 480, y: 200 }, { capacitance: 10e-6 }, 90);
  s.part('g1', 'ground', { x: 100, y: 320 });
  s.part('g2', 'ground', { x: 480, y: 320 });
  s.wire(s.t('v1', 'P'), s.t('r1', 'A'), [{ x: 100, y: 120 }]);
  s.wire(s.t('r1', 'B'), s.t('l1', 'A'));
  s.wire(s.t('l1', 'B'), s.t('c1', 'A'), [{ x: 480, y: 120 }]);
  s.wire(s.t('c1', 'B'), s.t('g2', 'G'));
  s.wire(s.t('v1', 'N'), s.t('g1', 'G'));
  return { doc: s.doc, ids: s.ids };
}

/** Golden case 11. A 5 V source switched onto R = 1 kΩ and C = 1 µF: v_C(1 ms) = 5(1 - e^-1) = 3.1606 V. */
export function createRcStepDocument(): SampleDocument {
  const s = new Sketch('sample-rc-step', 'RC step response');
  s.part('v1', 'dc_voltage', { x: 100, y: 200 }, { voltage: 5 }, 90);
  s.part('r1', 'resistor', { x: 240, y: 120 }, { resistance: 1000 });
  s.part('c1', 'capacitor', { x: 360, y: 200 }, { capacitance: 1e-6 }, 90);
  s.part('g1', 'ground', { x: 100, y: 320 });
  s.part('g2', 'ground', { x: 360, y: 320 });
  s.wire(s.t('v1', 'P'), s.t('r1', 'A'), [{ x: 100, y: 120 }]);
  s.wire(s.t('r1', 'B'), s.t('c1', 'A'), [{ x: 360, y: 120 }]);
  s.wire(s.t('c1', 'B'), s.t('g2', 'G'));
  s.wire(s.t('v1', 'N'), s.t('g1', 'G'));
  return { doc: s.doc, ids: s.ids };
}

export const SAMPLES: readonly { key: string; label: string; create: () => SampleDocument }[] = [
  { key: 'divider', label: 'Voltage divider', create: createVoltageDividerDocument },
  {
    key: 'series-parallel',
    label: 'Series-parallel network',
    create: createSeriesParallelDocument,
  },
  { key: 'series-rlc', label: 'Series RLC at resonance', create: createSeriesRlcDocument },
  { key: 'rc-step', label: 'RC step response', create: createRcStepDocument },
];

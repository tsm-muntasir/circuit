import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addComponent, addWire, compile, createEmptyDocument, solveDC } from '@eee/circuit-engine';
import type { DCSolved, SchematicDocument } from '@eee/circuit-engine';
import type { DmmDisplay } from './simulate.ts';
import { Bench } from './testBench.ts';

/*
 * One electrical connectivity model under both editors (docs/SIMULATION_ENGINE.md section 2). The schematic is compiled by
 * the engine's `compile`, and the bench is resolved into nets by `connectivity.ts` and turned into the same engine
 * `Circuit` by `netlist.ts`. A circuit built both ways must give the same voltages and currents from the same solver.
 */

/** 5 V, then 1 kΩ and 2 kΩ in series to ground, drawn as a schematic. */
function schematicDivider(): DCSolved {
  let doc: SchematicDocument = createEmptyDocument('t', 'divider', '2026-12-30T00:00:00.000Z');
  const place = (
    type: string,
    x: number,
    y: number,
    params: Record<string, number>,
    rotation: 0 | 90 | 180 | 270 = 0,
  ) => {
    const r = addComponent(doc, { type: type as never, position: { x, y }, params, rotation });
    assert.ok(r.ok);
    doc = r.doc;
    return r.id;
  };
  const vs = place('dc_voltage', 100, 200, { voltage: 5 }, 90);
  const r1 = place('resistor', 240, 120, { resistance: 1000 });
  const r2 = place('resistor', 380, 200, { resistance: 2000 }, 90);
  const g1 = place('ground', 100, 320, {});
  const g2 = place('ground', 380, 320, {});
  const wire = (a: [string, string], b: [string, string], via: { x: number; y: number }[] = []) => {
    const r = addWire(
      doc,
      { kind: 'terminal', componentId: a[0], terminal: a[1] },
      { kind: 'terminal', componentId: b[0], terminal: b[1] },
      via,
    );
    assert.ok(r.ok);
    doc = r.doc;
  };
  wire([vs, 'P'], [r1, 'A'], [{ x: 100, y: 120 }]);
  wire([r1, 'B'], [r2, 'A'], [{ x: 380, y: 120 }]);
  wire([r2, 'B'], [g2, 'G']);
  wire([vs, 'N'], [g1, 'G']);
  const compiled = compile(doc);
  assert.ok(compiled.circuit !== undefined);
  const r = solveDC(compiled.circuit!);
  assert.equal(r.status, 'ok');
  return r as DCSolved;
}

describe('the same circuit as a schematic and on a breadboard', () => {
  it('gives the same voltage across the 2 kΩ, 3.3333 V, and the same current, 1.6667 mA, from the same solver', () => {
    const s = schematicDivider();
    const schematicVolts = s.elements['R2']!.voltage;
    const schematicAmps = s.elements['R2']!.current;

    const b = new Bench();
    const psu = b.psu({ voltage: 5 });
    b.part('resistor', 'e1', { resistance: 1000, tolerance: 0 });
    b.part('resistor', 'd5', { resistance: 2000, tolerance: 0 });
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'b9');
    const dmm = b.dmm({ mode: 'vdc' });
    b.lead(dmm, 'VOHM', 'c5');
    b.lead(dmm, 'COM', 'c9');
    const solved = b.run();
    const benchVolts = (solved.displays[dmm] as DmmDisplay).value!;

    // The bench has the meter's 10 MΩ across the 2 kΩ and the supply's own small resistance: a few parts in 10 000.
    assert.ok(
      Math.abs(benchVolts - schematicVolts) < 1e-3 * schematicVolts,
      `${benchVolts} against ${schematicVolts}`,
    );
    assert.ok(Math.abs(schematicVolts - 10 / 3) < 1e-9);
    assert.ok(Math.abs(schematicAmps - 5 / 3000) < 1e-12);
    assert.equal(solved.verified, true);
  });

  it('two resistors in the board that no strip or wire joins are not connected: the meter across the second reads 0 V', () => {
    // 5 V across 1 kΩ and 2 kΩ, but the second resistor is not joined to the first: nothing flows and the meter reads 0 V.
    const b = new Bench();
    const psu = b.psu({ voltage: 5 });
    b.part('resistor', 'e1', { resistance: 1000, tolerance: 0 });
    b.part('resistor', 'd10', { resistance: 2000, tolerance: 0 });
    b.lead(psu, 'POS', 'a1');
    b.lead(psu, 'NEG', 'b14');
    const dmm = b.dmm({ mode: 'vdc' });
    b.lead(dmm, 'VOHM', 'c10');
    b.lead(dmm, 'COM', 'c14');
    const reading = (b.run().displays[dmm] as DmmDisplay).value!;
    assert.ok(Math.abs(reading) < 1e-3, `reading ${reading}`);
  });
});

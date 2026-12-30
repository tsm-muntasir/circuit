import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { solveAC } from '../analysis/ac.ts';
import type { ACSolved } from '../analysis/acTypes.ts';
import { compile } from '../compile/compile.ts';
import type { Circuit } from '../compile/circuit.ts';
import { solveDC } from '../analysis/dc.ts';
import { solveOperatingPoint } from '../nonlinear/newton.ts';
import type { NonlinearSolved } from '../nonlinear/newton.ts';
import { addComponent, addWire } from '../schematic/commands.ts';
import { createEmptyDocument } from '../schematic/types.ts';
import type { SchematicDocument } from '../schematic/types.ts';

/*
 * What the Designer does with a circuit that has a device in it: a schematic drawn with the editor's own commands, compiled,
 * and handed to the analyses the Designer calls. A diode on 5 V through 1 kΩ must give the operating point that the diode
 * equation gives (solved here by bisection), where it used to be refused as "planned for release 0.5".
 */

function diodeCircuit(): Circuit {
  let doc: SchematicDocument = createEmptyDocument('t', 'diode', '2026-12-30T00:00:00.000Z');
  const place = (
    type: string,
    x: number,
    y: number,
    params: Record<string, number> = {},
    rotation: 0 | 90 | 180 | 270 = 0,
  ) => {
    const r = addComponent(doc, { type: type as never, position: { x, y }, params, rotation });
    assert.ok(r.ok, r.ok ? '' : r.error);
    doc = r.doc;
    return r.id;
  };
  const vs = place('dc_voltage', 100, 200, { voltage: 5 }, 90);
  const r1 = place('resistor', 240, 120, { resistance: 1000 });
  const d1 = place('diode', 380, 200, { saturationCurrent: 1e-14, emissionCoefficient: 1 }, 90);
  const g1 = place('ground', 100, 320);
  const g2 = place('ground', 380, 320);
  const wire = (a: [string, string], b: [string, string], via: { x: number; y: number }[] = []) => {
    const r = addWire(
      doc,
      { kind: 'terminal', componentId: a[0], terminal: a[1] },
      { kind: 'terminal', componentId: b[0], terminal: b[1] },
      via,
    );
    assert.ok(r.ok, r.ok ? '' : r.error);
    doc = r.doc;
  };
  wire([vs, 'P'], [r1, 'A'], [{ x: 100, y: 120 }]);
  wire([r1, 'B'], [d1, 'A'], [{ x: 380, y: 120 }]);
  wire([d1, 'K'], [g2, 'G']);
  wire([vs, 'N'], [g1, 'G']);
  const compiled = compile(doc);
  assert.ok(compiled.circuit !== undefined, compiled.diagnostics.map((d) => d.message).join('; '));
  return compiled.circuit!;
}

describe('the Designer with a diode', () => {
  const VT = (1.380649e-23 * 300) / 1.602176634e-19;
  const expectedCurrent = (): number => {
    let lo = 1e-12;
    let hi = 5e-3;
    for (let k = 0; k < 300; k += 1) {
      const m = (lo + hi) / 2;
      if (5 - m * 1000 - VT * Math.log(m / 1e-14 + 1) > 0) lo = m;
      else hi = m;
    }
    return (lo + hi) / 2;
  };

  it('the linear DC solver still refuses it, and says why, so nobody reads a number that is not there', () => {
    const r = solveDC(diodeCircuit());
    assert.equal(r.status, 'failed');
  });

  it('the operating point is the one the diode equation gives, 4.3 mA, to 1e-4, and it is verified', () => {
    const r = solveOperatingPoint(diodeCircuit()) as NonlinearSolved;
    assert.equal(r.status, 'ok');
    assert.equal(r.verification.verified, true);
    const i = expectedCurrent();
    assert.ok(
      Math.abs(r.elements['R1']!.current - i) < 1e-4 * i,
      `${r.elements['R1']!.current} against ${i}`,
    );
  });

  it('small-signal AC about that point: the diode has the resistance Vt / I, so a 10 mV source gives 10 mV × rd / (R + rd) across it', () => {
    // The same drawing with an AC source that has the 5 V as its offset.
    const c = diodeCircuit();
    const elements = c.elements.map((e) =>
      e.type === 'dc_voltage'
        ? {
            ...e,
            type: 'ac_voltage' as const,
            params: { amplitude: 0.01, frequency: 1000, phase: 0, dcOffset: 5 },
          }
        : e,
    );
    const r = solveAC({ ...c, elements }, { frequencyHz: 1000 }) as ACSolved;
    assert.equal(r.status, 'ok');
    const i = expectedCurrent();
    const rd = VT / (i + 1e-14);
    const node = c.elements.find((e) => e.type === 'diode')!.nodes['A']!;
    const v = r.nodeVoltages[node]!;
    const expected = (0.01 * rd) / (1000 + rd);
    assert.ok(
      Math.abs(Math.hypot(v.re, v.im) - expected) < 1e-4 * expected,
      `${Math.hypot(v.re, v.im)} against ${expected}`,
    );
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compile } from '../compile/compile.ts';
import { renameDocument, updateSettings } from './commands.ts';
import { solveAC } from '../analysis/ac.ts';
import type { ACSolved } from '../analysis/acTypes.ts';
import { solveTransient } from '../analysis/transient.ts';
import type { TransientSolved } from '../analysis/transient.ts';
import { abs, arg } from '../complex/complex.ts';
import {
  SAMPLES,
  createRcStepDocument,
  createSeriesParallelDocument,
  createSeriesRlcDocument,
  createVoltageDividerDocument,
} from './samples.ts';

describe('sample circuits', () => {
  it('compile without any diagnostics', () => {
    for (const sample of SAMPLES) {
      const result = compile(sample.create().doc, { reportCrossings: true });
      assert.deepEqual(result.diagnostics, [], sample.key);
      assert.ok(result.circuit, sample.key);
    }
  });

  it('the divider has the netlist from the design document', () => {
    const { circuit } = compile(createVoltageDividerDocument().doc);
    assert.deepEqual(circuit!.nodes, ['0', 'n1', 'n2']);
    const r2 = circuit!.elements.find((e) => e.id === 'R2')!;
    assert.deepEqual(r2.nodes, { A: 'n2', B: '0' });
  });

  it('the series-parallel network has R2 and R3 across the same two nodes', () => {
    const { circuit } = compile(createSeriesParallelDocument().doc);
    const byId = Object.fromEntries(circuit!.elements.map((e) => [e.id, e]));
    assert.deepEqual(circuit!.nodes, ['0', 'n1', 'n2']);
    assert.deepEqual(byId['R1']!.nodes, { A: 'n1', B: 'n2' });
    assert.deepEqual(byId['R2']!.nodes, byId['R3']!.nodes);
    assert.deepEqual(byId['R2']!.nodes, { A: 'n2', B: '0' });
    assert.equal(byId['V1']!.params['voltage'], 12);
  });
});

describe('golden cases 9 and 11, drawn and solved end to end', () => {
  it('case 9: series RLC at resonance has I = 0.1 A at 0 degrees, V_L = 10 V at +90 and V_C = 10 V at -90', () => {
    const { circuit } = compile(createSeriesRlcDocument().doc);
    const result = solveAC(circuit!) as ACSolved;
    assert.equal(result.status, 'ok');
    assert.equal(result.verification.verified, true);
    assert.ok(Math.abs(result.omega - 1000) < 1e-9);
    const i = result.elements['R1']!.current;
    assert.ok(Math.abs(abs(i) - 0.1) < 1e-12 && Math.abs(arg(i)) < 1e-12);
    const vl = result.elements['L1']!.voltage;
    const vc = result.elements['C1']!.voltage;
    assert.ok(Math.abs(abs(vl) - 10) < 1e-9 && Math.abs((arg(vl) * 180) / Math.PI - 90) < 1e-9);
    assert.ok(Math.abs(abs(vc) - 10) < 1e-9 && Math.abs((arg(vc) * 180) / Math.PI + 90) < 1e-9);
    assert.ok(Math.abs(result.elements['V1']!.power.powerFactor! - 1) < 1e-12);
    assert.ok(Math.abs(result.totals.activeAbsorbed - 0.5) < 1e-12);
  });

  it('case 11: RC step response reaches 3.1606 V after 1 ms', () => {
    const { circuit } = compile(createRcStepDocument().doc);
    const result = solveTransient(circuit!, {
      stopTime: 1e-3,
      timeStep: 1e-5,
      initial: 'zero',
    }) as TransientSolved;
    assert.equal(result.status, 'ok');
    assert.equal(result.verification.verified, true);
    const v = result.elementVoltages['C1']!;
    assert.ok(Math.abs(v[v.length - 1]! - 3.1606) < 5e-5);
  });
});

describe('document settings', () => {
  const { doc } = createVoltageDividerDocument();

  it('renames, trimming whitespace, and rejects empty or very long names', () => {
    const renamed = renameDocument(doc, '  RC filter  ');
    assert.ok(renamed.ok);
    assert.equal(renamed.doc.meta.name, 'RC filter');
    assert.equal(renameDocument(doc, '   ').ok, false);
    assert.equal(renameDocument(doc, 'x'.repeat(121)).ok, false);
  });

  it('updates display settings and keeps the grid size', () => {
    const edited = updateSettings(doc, { showValues: false, symbolStandard: 'IEC' });
    assert.ok(edited.ok);
    assert.equal(edited.doc.settings.showValues, false);
    assert.equal(edited.doc.settings.symbolStandard, 'IEC');
    assert.equal(edited.doc.settings.gridSize, doc.settings.gridSize);
    assert.equal(updateSettings(doc, { symbolStandard: 'DIN' as never }).ok, false);
  });
});

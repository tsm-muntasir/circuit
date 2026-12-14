import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compile } from '../compile/compile.ts';
import { renameDocument, updateSettings } from './commands.ts';
import { SAMPLES, createSeriesParallelDocument, createVoltageDividerDocument } from './samples.ts';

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

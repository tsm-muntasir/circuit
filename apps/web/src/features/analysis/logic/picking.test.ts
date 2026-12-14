import {
  compile,
  createSeriesParallelDocument,
  createVoltageDividerDocument,
  hitTest,
} from '@eee/circuit-engine';
import { describe, expect, it } from 'vitest';
import { findAnalysis } from './catalog';
import { elementAtHit, nodeAtHit, pickValue } from './picking';

describe('picking from the canvas', () => {
  const { doc, ids } = createSeriesParallelDocument();
  const lookup = compile(doc);

  it('a terminal gives its node', () => {
    // R2.A is the top of R2 at (360, 160).
    expect(nodeAtHit(doc, lookup, hitTest(doc, { x: 360, y: 160 }))).toBe(
      lookup.terminalNodes[`${ids['r2']}.A`],
    );
  });

  it('a junction gives its node', () => {
    const jTop = doc.junctions[ids['jTop']!]!.position;
    expect(nodeAtHit(doc, lookup, hitTest(doc, jTop))).toBe(lookup.junctionNodes[ids['jTop']!]);
  });

  it('a wire gives the node it belongs to', () => {
    // A point on the wire from R1.B to the top junction, at (320, 120).
    const hit = hitTest(doc, { x: 320, y: 120 });
    expect(hit?.kind).toBe('wire');
    expect(nodeAtHit(doc, lookup, hit)).toBe(lookup.terminalNodes[`${ids['r1']}.B`]);
  });

  it('empty canvas and component bodies give no node', () => {
    expect(nodeAtHit(doc, lookup, undefined)).toBeUndefined();
    expect(nodeAtHit(doc, lookup, hitTest(doc, { x: 240, y: 126 }))).toBeUndefined();
  });

  it('a part, or one of its terminals, gives its reference, if the type is allowed', () => {
    const body = hitTest(doc, { x: 240, y: 126 });
    expect(body?.kind).toBe('component');
    expect(elementAtHit(doc, body, ['resistor'])).toBe('R1');
    expect(elementAtHit(doc, body, ['capacitor'])).toBeUndefined();
    expect(elementAtHit(doc, hitTest(doc, { x: 200, y: 120 }), undefined)).toBe('R1');
  });

  it('chooses by the kind of field being picked', () => {
    const thevenin = findAnalysis('thevenin')!;
    const [positive, , load] = thevenin.fields as [
      (typeof thevenin.fields)[number],
      unknown,
      (typeof thevenin.fields)[number],
    ];
    const body = hitTest(doc, { x: 240, y: 126 });
    expect(pickValue(doc, lookup, positive, hitTest(doc, { x: 360, y: 160 }))).toMatch(/^n\d+$/);
    expect(pickValue(doc, lookup, load, body)).toBe('R1');
    expect(pickValue(doc, lookup, positive, body)).toBeUndefined();
  });

  it('works on the other sample circuit too', () => {
    const divider = createVoltageDividerDocument();
    const dividerLookup = compile(divider.doc);
    expect(nodeAtHit(divider.doc, dividerLookup, hitTest(divider.doc, { x: 200, y: 120 }))).toBe(
      'n1',
    );
  });
});

import { COMPONENT_TYPES, TERMINAL_LAYOUT } from '@eee/circuit-engine';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GLYPHS } from './glyphs';
import { valueLabel } from './valueLabel';

describe('glyphs', () => {
  it('has a symbol for every component type', () => {
    expect(Object.keys(GLYPHS).sort()).toEqual([...COMPONENT_TYPES].sort());
  });

  it('draws something for every component in both symbol standards', () => {
    for (const type of COMPONENT_TYPES) {
      for (const standard of ['ANSI', 'IEC'] as const) {
        const markup = renderToStaticMarkup(<svg>{GLYPHS[type]({ standard, params: {} })}</svg>);
        expect(markup.length, `${type} ${standard}`).toBeGreaterThan('<svg></svg>'.length);
      }
    }
  });

  it('reaches every terminal: each terminal position appears in the symbol path data', () => {
    // A lead must end exactly on its terminal (grid cells x 20 px), or wires would not meet it.
    const expectedMisses: Record<string, string[]> = {};
    for (const type of COMPONENT_TYPES) {
      const markup = renderToStaticMarkup(
        <svg>{GLYPHS[type]({ standard: 'ANSI', params: {} })}</svg>,
      );
      const numbers = [...markup.matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
      for (const [terminal, cell] of Object.entries(TERMINAL_LAYOUT[type])) {
        const pxX = cell.x * 20;
        const pxY = cell.y * 20;
        const present = (n: number): boolean =>
          n === 0 || numbers.includes(n) || numbers.includes(-n);
        if (!present(pxX) || !present(pxY)) (expectedMisses[type] ??= []).push(terminal);
      }
    }
    expect(expectedMisses).toEqual({});
  });

  it('uses the box resistor for IEC and the zig-zag for ANSI', () => {
    const ansi = renderToStaticMarkup(
      <svg>{GLYPHS.resistor({ standard: 'ANSI', params: {} })}</svg>,
    );
    const iec = renderToStaticMarkup(<svg>{GLYPHS.resistor({ standard: 'IEC', params: {} })}</svg>);
    expect(ansi).toContain('<path');
    expect(ansi).not.toContain('<rect');
    expect(iec).toContain('<rect');
  });

  it('shows a switch lever closed or open depending on its state', () => {
    const open = renderToStaticMarkup(
      <svg>{GLYPHS.switch({ standard: 'ANSI', params: { closed: false } })}</svg>,
    );
    const closed = renderToStaticMarkup(
      <svg>{GLYPHS.switch({ standard: 'ANSI', params: { closed: true } })}</svg>,
    );
    expect(open).not.toEqual(closed);
  });
});

describe('valueLabel', () => {
  const base = {
    id: 'c1',
    ref: 'X1',
    position: { x: 0, y: 0 },
    rotation: 0 as const,
    flip: { h: false, v: false },
  };

  it('formats values with SI prefixes and units', () => {
    expect(valueLabel({ ...base, type: 'resistor', params: { resistance: 4700 } })).toBe('4.7 kΩ');
    expect(valueLabel({ ...base, type: 'capacitor', params: { capacitance: 2.2e-6 } })).toBe(
      '2.2 µF',
    );
    expect(valueLabel({ ...base, type: 'dc_voltage', params: { voltage: 10 } })).toBe('10 V');
    expect(
      valueLabel({ ...base, type: 'ac_voltage', params: { amplitude: 5, frequency: 1000 } }),
    ).toBe('5 V @ 1 kHz');
  });

  it('shows a question mark for a missing value and nothing for parts without one', () => {
    expect(valueLabel({ ...base, type: 'resistor', params: {} })).toBe('?');
    expect(valueLabel({ ...base, type: 'ground', params: {} })).toBe('');
  });
});

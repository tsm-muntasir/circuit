/**
 * A full bench for measuring the Virtual Lab (NFR: 60 fps with a full breadboard and 40 parts). A full-size breadboard,
 * the four instruments, 40 parts laid out in rows on the table and 30 jumper wires across the breadboard. It is valid
 * against the bench schema.
 */
export const BENCH_STORAGE_KEY = 'eee.vlab.bench.v1';

const PARTS: { type: string; prefix: string; params: Record<string, number | string | boolean> }[] =
  [
    { type: 'resistor', prefix: 'R', params: { resistance: 1000, tolerance: 5 } },
    { type: 'led', prefix: 'D', params: { colour: 'red' } },
    { type: 'capacitor', prefix: 'C', params: { capacitance: 1e-7 } },
    { type: 'transistor-npn', prefix: 'Q', params: { model: '2N3904' } },
    { type: 'ic-dip8', prefix: 'U', params: { device: 'generic' } },
  ];

export interface BigBench {
  document: Record<string, unknown>;
  parts: number;
}

export function bigBench(partCount = 40, wireCount = 30): BigBench {
  const counters = new Map<string, number>();
  const parts = Array.from({ length: partCount }, (_, i) => {
    const kind = PARTS[i % PARTS.length]!;
    const n = (counters.get(kind.prefix) ?? 0) + 1;
    counters.set(kind.prefix, n);
    return {
      id: `p${i + 1}`,
      type: kind.type,
      ref: `${kind.prefix}${n}`,
      x: -520 + (i % 10) * 40,
      y: 130 + Math.floor(i / 10) * 40,
      rotation: 0,
      params: kind.params,
    };
  });
  const hole = (column: number, row: string) => ({
    kind: 'hole',
    boardId: 'b1',
    hole: `t/${column}/${row}`,
  });
  const colours = ['red', 'black', 'yellow', 'green', 'blue', 'white'];
  const wires = Array.from({ length: wireCount }, (_, i) => ({
    id: `w${i + 1}`,
    kind: 'mm',
    colour: colours[i % colours.length],
    length: 50,
    a: hole(2 * i + 1, 'a'),
    b: hole(2 * i + 2, 'e'),
    route: [],
  }));
  const now = '2026-12-14T00:00:00.000Z';
  return {
    document: {
      schemaVersion: 1,
      id: 'perf-bench',
      meta: { name: 'Full bench', createdAt: now, modifiedAt: now },
      seed: 1,
      settings: {
        mode: 'learning',
        toleranceMode: 'nominal',
        contactResistance: 0,
        damage: true,
        instrumentAccuracy: false,
      },
      boards: [{ id: 'b1', model: 'bb-830', x: 0, y: 38.1, rotation: 0 }],
      parts,
      instruments: [
        { id: 'i1', type: 'psu', ref: 'PSU1', x: -330, y: -250, rotation: 0, panel: {} },
        { id: 'i2', type: 'dmm', ref: 'DMM1', x: -120, y: -230, rotation: 0, panel: {} },
        { id: 'i3', type: 'scope', ref: 'OSC1', x: 120, y: -250, rotation: 0, panel: {} },
        { id: 'i4', type: 'fgen', ref: 'FG1', x: 380, y: -250, rotation: 0, panel: {} },
      ],
      wires,
    },
    parts: partCount,
  };
}

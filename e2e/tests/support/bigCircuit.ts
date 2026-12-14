/**
 * A large circuit for measuring the editor (NFR-4: 500 components and 800 wires). Resistors sit on a grid, each
 * wired to its right-hand neighbour, and to the one below it where there is room, until there are 800 wires.
 * It is a drawing for the editor to move around, not a circuit anyone solves.
 */
export interface BigCircuit {
  document: Record<string, unknown>;
  components: number;
  wires: number;
}

export function bigCircuit(columns = 25, rows = 20, wireCount = 800): BigCircuit {
  const components: Record<string, unknown> = {};
  const wires: Record<string, unknown> = {};
  const id = (row: number, col: number): string => `c${row * columns + col + 1}`;
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < columns; col += 1) {
      components[id(row, col)] = {
        id: id(row, col),
        type: 'resistor',
        ref: `R${row * columns + col + 1}`,
        position: { x: 120 + col * 160, y: 120 + row * 120 },
        rotation: 0,
        flip: { h: false, v: false },
        params: { resistance: 1000 },
      };
    }
  }
  let n = 0;
  const connect = (a: string, ta: string, b: string, tb: string): void => {
    if (n >= wireCount) return;
    n += 1;
    wires[`w${n}`] = {
      id: `w${n}`,
      from: { kind: 'terminal', componentId: a, terminal: ta },
      to: { kind: 'terminal', componentId: b, terminal: tb },
      waypoints: [],
    };
  };
  for (let row = 0; row < rows; row += 1)
    for (let col = 0; col + 1 < columns; col += 1)
      connect(id(row, col), 'B', id(row, col + 1), 'A');
  for (let row = 0; row + 1 < rows; row += 1)
    for (let col = 0; col < columns; col += 1) connect(id(row, col), 'A', id(row + 1, col), 'A');
  const now = '2026-01-01T00:00:00.000Z';
  return {
    document: {
      schemaVersion: 1,
      id: 'perf-circuit',
      meta: { name: 'Large circuit', createdAt: now, modifiedAt: now },
      settings: { gridSize: 20, symbolStandard: 'ANSI', showLabels: true, showValues: true },
      components,
      junctions: {},
      wires,
      netLabels: {},
      ports: {},
      annotations: {},
    },
    components: Object.keys(components).length,
    wires: Object.keys(wires).length,
  };
}

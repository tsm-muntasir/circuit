import { solveDC } from '../analysis/dc.ts';
import {
  makeCurrentSource,
  makeResistor,
  makeVoltageSource,
  withElements,
} from '../analysis/circuitOps.ts';
import type { Circuit } from '../compile/circuit.ts';
import { GROUND_NODE } from '../compile/circuit.ts';
import { textQuantity } from '../trace/latex.ts';
import { NOISE_FLOOR, TOLERANCE, checkRelative } from '../verify/report.ts';
import type { VerificationCheck } from '../verify/report.ts';
import type { PortAnalysis } from './port.ts';

/** Port names in the equivalent circuits: terminal "a" is the positive one, ground is terminal "b". */
export const PORT_POSITIVE = 'a';

function equivalentShell(elements: Circuit['elements'], nodes: string[], id: string): Circuit {
  return {
    id,
    ground: GROUND_NODE,
    nodes,
    elements,
    ports: [{ id: 'port', name: 'a-b', positive: PORT_POSITIVE, negative: GROUND_NODE }],
    sourceMap: {},
    nodeLabels: { [PORT_POSITIVE]: ['a'], [GROUND_NODE]: ['b'] },
  };
}

/** `Vth` in series with `Rth`, with terminal a on the resistor side. A zero Rth leaves the source alone. */
export function theveninEquivalent(vth: number, rth: number): Circuit {
  if (rth === 0) {
    return equivalentShell(
      [makeVoltageSource('VTH', PORT_POSITIVE, GROUND_NODE, vth)],
      [GROUND_NODE, PORT_POSITIVE],
      'thevenin',
    );
  }
  return equivalentShell(
    [makeVoltageSource('VTH', 'x', GROUND_NODE, vth), makeResistor('RTH', 'x', PORT_POSITIVE, rth)],
    [GROUND_NODE, 'x', PORT_POSITIVE],
    'thevenin',
  );
}

/** `In` in parallel with `Rn`. The source pushes `In` into terminal a, as a short circuit would carry it out. */
export function nortonEquivalent(inorton: number, rn: number): Circuit {
  return equivalentShell(
    [
      makeCurrentSource('IN', GROUND_NODE, PORT_POSITIVE, inorton),
      makeResistor('RN', PORT_POSITIVE, GROUND_NODE, rn),
    ],
    [GROUND_NODE, PORT_POSITIVE],
    'norton',
  );
}

/**
 * Solve the equivalent circuit with each test load across it and compare with the original
 * network's port voltage for the same load. This tests the equivalent circuit object itself,
 * not just the formulas that produced it.
 */
export function checkEquivalentCircuit(
  analysis: PortAnalysis,
  equivalent: Circuit,
  name: string,
): VerificationCheck[] {
  return analysis.loadPoints.map(({ resistance, voltage }) => {
    const label = `The ${name} equivalent circuit, solved with a ${textQuantity(resistance, 'Ω')} load, matches the original`;
    const solved = solveDC(
      withElements(equivalent, makeResistor('LOAD_E', PORT_POSITIVE, GROUND_NODE, resistance)),
    );
    if (solved.status === 'failed')
      return checkRelative(
        `equivalent.${name}.${resistance}`,
        label,
        1,
        TOLERANCE.identity,
        'The equivalent could not be solved.',
      );
    const got = solved.nodeVoltages[PORT_POSITIVE]!;
    const scale = Math.max(Math.abs(got), Math.abs(voltage));
    const error = scale <= NOISE_FLOOR ? 0 : Math.abs(got - voltage) / scale;
    return checkRelative(`equivalent.${name}.${resistance}`, label, error, TOLERANCE.identity);
  });
}

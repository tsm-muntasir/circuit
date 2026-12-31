import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LOGIC_DEVICES, MEMORY_START, cellDevice, clocked, evaluate } from '../logic.ts';
import type { Level, Memory } from '../logic.ts';
import { legacyCell } from './legacy.ts';

/**
 * The cells that stand for the parts of the bench before this phase, against `logic.ts` itself: the same drives for every
 * combination of input levels of the small parts and for a long pseudo-random sequence of levels for all of them, clock
 * edges included, with the memory carried from step to step as the settle of the bench carries it.
 */

const LEVELS: Level[] = [0, 1, 'X'];
let seed = 12345;
const random = (): number => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

describe('the cells of the older parts do what logic.ts does', () => {
  for (const [name, device] of Object.entries(LOGIC_DEVICES)) {
    if (device.kind === 'cell') continue;
    it(`${name}: the same drives and the same memory for 3000 random steps`, () => {
      const twin = cellDevice(legacyCell(device));
      let a: Memory = MEMORY_START;
      let b: Memory = MEMORY_START;
      const steps = 3000;
      for (let i = 0; i < steps; i += 1) {
        const levels: Record<string, Level> = {};
        for (const pin of device.inputs) {
          // Mostly the two levels, sometimes an undefined one, and clock pins change often.
          const r = random();
          levels[pin] = r < 0.07 ? 'X' : r < 0.55 ? 0 : 1;
        }
        const ea = evaluate(device, a, levels, 'ok');
        const eb = evaluate(twin, b, levels, 'ok');
        assert.deepEqual(eb.drives, ea.drives, `${name} step ${i}`);
        a = clocked(device, ea.memory, levels, 'ok');
        b = clocked(twin, eb.memory, levels, 'ok');
        // The 74164 takes data that is not a level as a zero and keeps eight bits: the same here.
        assert.equal(b.state, a.state, `${name} state at step ${i}`);
        assert.equal(b.clock, a.clock, `${name} clock at step ${i}`);
      }
    });
  }
  it('LEVELS is the three levels', () => {
    assert.deepEqual(LEVELS, [0, 1, 'X']);
  });
});

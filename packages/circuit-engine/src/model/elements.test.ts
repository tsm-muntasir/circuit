import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { TERMINAL_LAYOUT } from '../schematic/geometry.ts';
import {
  COMPONENT_DEFS,
  COMPONENT_TYPES,
  CONTROLLER_TYPES,
  TWO_TERMINAL_TYPES,
  VOLTAGE_SOURCE_TYPES,
  isComponentType,
  isElementType,
} from './elements.ts';
import { validateParam } from './params.ts';

describe('component catalog', () => {
  it('defines every listed component type exactly once', () => {
    assert.equal(new Set(COMPONENT_TYPES).size, COMPONENT_TYPES.length);
    assert.deepEqual(Object.keys(COMPONENT_DEFS).sort(), [...COMPONENT_TYPES].sort());
    for (const type of COMPONENT_TYPES) assert.equal(COMPONENT_DEFS[type].type, type);
  });

  it('gives every part uniquely named terminals', () => {
    for (const def of Object.values(COMPONENT_DEFS)) {
      assert.ok(def.terminals.length >= 1, def.type);
      assert.equal(new Set(def.terminals).size, def.terminals.length, def.type);
    }
  });

  it('has a drawing position for every terminal, on whole grid cells and not overlapping', () => {
    for (const def of Object.values(COMPONENT_DEFS)) {
      const layout = TERMINAL_LAYOUT[def.type];
      assert.deepEqual(Object.keys(layout).sort(), [...def.terminals].sort(), def.type);
      const seen = new Set<string>();
      for (const point of Object.values(layout)) {
        assert.ok(Number.isInteger(point.x) && Number.isInteger(point.y), def.type);
        const key = `${point.x},${point.y}`;
        assert.ok(!seen.has(key), `${def.type} has two terminals at ${key}`);
        seen.add(key);
      }
    }
  });

  it('has valid, uniquely keyed parameters whose defaults satisfy their own limits', () => {
    for (const def of Object.values(COMPONENT_DEFS)) {
      const keys = def.params.map((p) => p.key);
      assert.equal(new Set(keys).size, keys.length, def.type);
      for (const param of def.params) {
        if (param.key === 'controller') continue; // must be chosen by the user
        const result = validateParam(param, param.default);
        assert.equal(result.ok, true, `${def.type}.${param.key}: ${JSON.stringify(result)}`);
        if (param.kind === 'enum') assert.ok((param.choices ?? []).length > 0, def.type);
      }
    }
  });

  it('uses a unique prefix per kind of part, and shares prefixes only where intended', () => {
    const prefixOwners = new Map<string, string[]>();
    for (const def of Object.values(COMPONENT_DEFS)) {
      prefixOwners.set(def.refPrefix, [...(prefixOwners.get(def.refPrefix) ?? []), def.type]);
    }
    for (const [prefix, types] of prefixOwners) {
      if (types.length > 1) {
        // Same family of part, so sharing the reference prefix is natural.
        const allowed = [
          ['dc_voltage', 'ac_voltage'],
          ['dc_current', 'ac_current'],
          ['bjt_npn', 'bjt_pnp'],
          ['mosfet_n', 'mosfet_p'],
        ];
        assert.ok(
          allowed.some((group) => types.every((t) => group.includes(t))),
          `prefix ${prefix} is shared by ${types.join(', ')}`,
        );
      }
    }
  });

  it('classifies parts consistently', () => {
    assert.equal(isComponentType('resistor'), true);
    assert.equal(isComponentType('toString'), false);
    assert.equal(isElementType('ground'), false);
    assert.equal(isElementType('open'), false);
    assert.equal(isElementType('resistor'), true);
    for (const type of VOLTAGE_SOURCE_TYPES)
      assert.ok(COMPONENT_DEFS[type].terminals.includes('P'));
    for (const type of TWO_TERMINAL_TYPES) assert.ok(COMPONENT_DEFS[type].terminals.length >= 2);
    for (const type of CONTROLLER_TYPES) assert.equal(isElementType(type), true);
  });
});

describe('validateParam', () => {
  const resistance = COMPONENT_DEFS.resistor.params[0]!;
  const tolerance = COMPONENT_DEFS.resistor.params[1]!;
  const coupling = COMPONENT_DEFS.coupled_inductors.params[2]!;
  const closed = COMPONENT_DEFS.switch.params[0]!;
  const color = COMPONENT_DEFS.led.params[0]!;

  it('parses engineering notation', () => {
    assert.deepEqual(validateParam(resistance, '4.7k'), { ok: true, value: 4700 });
    assert.deepEqual(validateParam(resistance, '2.2 kΩ'), { ok: true, value: 2200 });
    assert.deepEqual(validateParam(resistance, 100), { ok: true, value: 100 });
  });

  it('rejects zero and negative resistance but allows zero tolerance', () => {
    assert.equal(validateParam(resistance, 0).ok, false);
    assert.equal(validateParam(resistance, -5).ok, false);
    assert.equal(validateParam(tolerance, 0).ok, true);
    assert.equal(validateParam(tolerance, -1).ok, false);
  });

  it('rejects non-numbers and non-finite numbers', () => {
    assert.equal(validateParam(resistance, 'abc').ok, false);
    assert.equal(validateParam(resistance, NaN).ok, false);
    assert.equal(validateParam(resistance, Infinity).ok, false);
    assert.equal(validateParam(resistance, true).ok, false);
  });

  it('enforces inclusive limits', () => {
    assert.equal(validateParam(coupling, 1).ok, true);
    assert.equal(validateParam(coupling, -1).ok, true);
    assert.equal(validateParam(coupling, 1.01).ok, false);
  });

  it('checks booleans and enums', () => {
    assert.equal(validateParam(closed, true).ok, true);
    assert.equal(validateParam(closed, 'yes').ok, false);
    assert.equal(validateParam(color, 'green').ok, true);
    assert.equal(validateParam(color, 'purple').ok, false);
  });
});

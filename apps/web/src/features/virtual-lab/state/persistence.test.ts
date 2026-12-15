import { applyEdit } from '@eee/lab-core';
import { describe, expect, it } from 'vitest';
import { newBench } from './benchStore';
import { STORAGE_KEY, loadLocalBench, saveLocalBench } from './persistence';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    data,
  };
}

describe('the bench kept in the browser', () => {
  it('saves and restores a bench with parts exactly', () => {
    const storage = memoryStorage();
    const doc = applyEdit(newBench('Kept'), {
      type: 'add',
      objectType: 'resistor',
      x: 10,
      y: 20,
    }).doc;
    expect(saveLocalBench(doc, storage)).toBe(true);
    expect(loadLocalBench(storage)).toEqual(doc);
  });

  it('gives nothing when nothing is saved', () => {
    expect(loadLocalBench(memoryStorage())).toBeNull();
    expect(loadLocalBench(undefined)).toBeNull();
  });

  it('gives nothing for text that is not JSON or not a bench', () => {
    expect(loadLocalBench(memoryStorage({ [STORAGE_KEY]: '{oops' }))).toBeNull();
    expect(loadLocalBench(memoryStorage({ [STORAGE_KEY]: '{"schemaVersion":1}' }))).toBeNull();
    expect(loadLocalBench(memoryStorage({ [STORAGE_KEY]: 'null' }))).toBeNull();
  });

  it('refuses a stored bench that holds a part the lab does not have', () => {
    const doc = applyEdit(newBench('Kept'), {
      type: 'add',
      objectType: 'resistor',
      x: 0,
      y: 0,
    }).doc;
    const bad = JSON.parse(JSON.stringify(doc)) as typeof doc;
    bad.parts[0]!.type = 'flux-capacitor';
    expect(loadLocalBench(memoryStorage({ [STORAGE_KEY]: JSON.stringify(bad) }))).toBeNull();
  });

  it('reports a store that refuses the write', () => {
    const full = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(saveLocalBench(newBench('x'), full)).toBe(false);
    expect(saveLocalBench(newBench('x'), undefined)).toBe(false);
  });
});

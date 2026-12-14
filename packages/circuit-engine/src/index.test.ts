import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as engine from './index.ts';

describe('public API', () => {
  it('exposes the engine version as semver', () => {
    assert.match(engine.ENGINE_VERSION, /^\d+\.\d+\.\d+$/);
  });

  it('exposes the Phase 2 foundations', () => {
    for (const name of [
      'parseValue',
      'formatValue',
      'complex',
      'div',
      'createDiagnostic',
      'DIAGNOSTIC_CODES',
      'approxEqual',
    ] as const) {
      assert.equal(typeof engine[name], name === 'DIAGNOSTIC_CODES' ? 'object' : 'function', name);
    }
  });
});

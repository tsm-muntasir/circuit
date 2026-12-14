import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DIAGNOSTIC_CODES, createDiagnostic, severityOf } from './diagnostics.ts';

describe('diagnostics', () => {
  it('has no duplicate codes', () => {
    assert.equal(new Set(DIAGNOSTIC_CODES).size, DIAGNOSTIC_CODES.length);
  });

  it('derives severity from the code prefix', () => {
    assert.equal(severityOf('E_NO_GROUND'), 'error');
    assert.equal(severityOf('W_NEAR_MISS'), 'warning');
    assert.equal(severityOf('I_CROSSING_NOT_CONNECTED'), 'info');
  });

  it('every code is a known prefix followed by upper-case words', () => {
    for (const code of DIAGNOSTIC_CODES) {
      assert.match(code, /^[EWI]_[A-Z]+(?:_[A-Z]+)*$/, code);
    }
  });

  it('creates a diagnostic whose severity cannot disagree with its code', () => {
    const d = createDiagnostic('E_VSOURCE_LOOP', 'V1 and V2 form a loop.', {
      elementIds: ['V1', 'V2'],
      suggestion: 'Add a series resistance.',
    });
    assert.deepEqual(d, {
      code: 'E_VSOURCE_LOOP',
      severity: 'error',
      message: 'V1 and V2 form a loop.',
      elementIds: ['V1', 'V2'],
      suggestion: 'Add a series resistance.',
    });
  });
});

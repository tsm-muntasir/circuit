import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { applyEdit } from './document.ts';
import { mistakeKey, withMistakes } from './simulate.ts';
import type { simulate } from './simulate.ts';
import { Bench } from './testBench.ts';

const codes = (s: ReturnType<typeof simulate>): string[] => s.findings.map((f) => f.code);

function withExperiment(b: Bench): void {
  const r = applyEdit(b.doc, { type: 'setExperiment', slug: 'ohms-law' });
  assert.equal(r.error, undefined);
  b.doc = r.doc;
}

describe('assessment mode, and handing in', () => {
  it('the mode is a setting of the bench, and only two values are allowed', () => {
    const b = new Bench();
    const on = applyEdit(b.doc, { type: 'setSetting', key: 'mode', value: 'assessment' });
    assert.equal(on.doc.settings.mode, 'assessment');
    assert.equal(
      applyEdit(b.doc, { type: 'setSetting', key: 'mode', value: 'exam' }).error,
      'bad-value',
    );
  });

  it('handing in records the score, and after it the bench is refused every change but a new start', () => {
    const b = new Bench();
    withExperiment(b);
    const handed = applyEdit(b.doc, {
      type: 'submit',
      at: '2026-12-17T10:00:00.000Z',
      score: 71.5,
      max: 100,
    });
    assert.equal(handed.error, undefined);
    assert.deepEqual(handed.doc.experiment!.submission, {
      at: '2026-12-17T10:00:00.000Z',
      score: 71.5,
      max: 100,
    });
    for (const edit of [
      { type: 'add', objectType: 'resistor', x: 0, y: 0 },
      { type: 'setConclusion', text: 'changed' },
      { type: 'submit', at: 'later', score: 100, max: 100 },
    ] as const)
      assert.equal(applyEdit(handed.doc, edit).error, 'submitted', edit.type);
    assert.equal(applyEdit(handed.doc, { type: 'rename', name: 'Kept' }).error, undefined);
    assert.equal(applyEdit(handed.doc, { type: 'setExperiment', slug: null }).error, undefined);
  });

  it('a score outside the maximum, or an empty experiment, is refused', () => {
    const b = new Bench();
    assert.equal(
      applyEdit(b.doc, { type: 'submit', at: 'x', score: 1, max: 100 }).error,
      'bad-value',
    );
    withExperiment(b);
    assert.equal(
      applyEdit(b.doc, { type: 'submit', at: 'x', score: 101, max: 100 }).error,
      'bad-value',
    );
    assert.equal(
      applyEdit(b.doc, { type: 'submit', at: 'x', score: -1, max: 100 }).error,
      'bad-value',
    );
  });

  it('mistakes are noted once each, only in assessment mode, only in an experiment, and not after handing in', () => {
    const b = new Bench();
    const finding = {
      code: 'SHORT_CIRCUIT',
      severity: 'warning',
      objects: [{ kind: 'instrument' as const, id: 'i1' }],
    };
    // Learning mode: nothing is noted.
    withExperiment(b);
    b.psu();
    assert.equal(withMistakes(b.doc, [finding]), b.doc);
    b.doc = applyEdit(b.doc, { type: 'setSetting', key: 'mode', value: 'assessment' }).doc;
    // Something that is not a mistake of the student's is not noted, nor is anything while nothing is switched on.
    assert.equal(withMistakes(b.doc, [{ ...finding, code: 'SOLVE_FAILED' }]), b.doc);
    const noted = withMistakes(b.doc, [finding, finding, { ...finding, severity: 'info' }]);
    assert.deepEqual(Object.keys(noted.experiment!.mistakes!), [mistakeKey(finding)]);
    // The same mistake again is the same document.
    assert.equal(withMistakes(noted, [finding]), noted);
    const other = withMistakes(noted, [{ ...finding, code: 'FUSE_BLOWN' }]);
    assert.equal(Object.keys(other.experiment!.mistakes!).length, 2);
    const handed = applyEdit(other, { type: 'submit', at: 'x', score: 1, max: 2 }).doc;
    assert.equal(withMistakes(handed, [{ ...finding, code: 'PART_FAILED' }]), handed);
    const quiet = new Bench();
    withExperiment(quiet);
    quiet.doc = applyEdit(quiet.doc, { type: 'setSetting', key: 'mode', value: 'assessment' }).doc;
    assert.equal(withMistakes(quiet.doc, [finding]), quiet.doc);
    // Without an experiment there is nowhere to note it.
    const bare = new Bench();
    bare.psu();
    bare.doc = applyEdit(bare.doc, { type: 'setSetting', key: 'mode', value: 'assessment' }).doc;
    assert.equal(withMistakes(bare.doc, [finding]), bare.doc);
  });
});

describe('the mistakes of the parts', () => {
  it('an LED the wrong way round is named, and the right way round is not', () => {
    const wrong = new Bench();
    const psu = wrong.psu({ voltage: 5 });
    wrong.part('resistor', 'e1', { resistance: 220, tolerance: 0 });
    wrong.part('led', 'd5', {});
    wrong.lead(psu, 'POS', 'a6');
    wrong.lead(psu, 'NEG', 'a1');
    assert.ok(codes(wrong.run()).includes('LED_REVERSED'));
    const right = new Bench();
    const p = right.psu({ voltage: 5 });
    right.part('resistor', 'e1', { resistance: 220, tolerance: 0 });
    right.part('led', 'd5', {});
    right.lead(p, 'POS', 'a1');
    right.lead(p, 'NEG', 'a6');
    assert.equal(codes(right.run()).includes('LED_REVERSED'), false);
  });

  it('an op-amp with no supply is named', () => {
    const b = new Bench();
    b.part('ic-dip8', 'f1', { device: 'LM741' });
    const s = b.run();
    assert.ok(codes(s).includes('IC_NOT_POWERED'));
    // A generic IC is only a shape, and has no supply to miss.
    const generic = new Bench();
    generic.part('ic-dip8', 'f1', { device: 'generic' });
    assert.equal(codes(generic.run()).includes('IC_NOT_POWERED'), false);
  });
});

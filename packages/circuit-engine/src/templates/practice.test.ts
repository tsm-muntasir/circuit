import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { answerText } from '../marking/marking.ts';
import { TEMPLATES } from './catalog.ts';
import { generateProblem, markPractice, practiceTopics, seededRandom } from './practice.ts';
import { solveProblem } from './solveProblem.ts';

describe('seeded random numbers', () => {
  it('repeat for the same seed, differ between seeds, and stay in [0, 1)', () => {
    const a = seededRandom(7);
    const b = seededRandom(7);
    const c = seededRandom(8);
    const seqA = Array.from({ length: 5 }, a);
    assert.deepEqual(seqA, Array.from({ length: 5 }, b));
    assert.notDeepEqual(seqA, Array.from({ length: 5 }, c));
    for (const x of Array.from({ length: 1000 }, a)) assert.ok(x >= 0 && x < 1);
  });
});

describe('practice problems', () => {
  it('the same seed gives the same problem, and different seeds give different ones', () => {
    const first = generateProblem({ template: 'voltage-divider', unknown: 'vout', seed: 42 })!;
    const again = generateProblem({ template: 'voltage-divider', unknown: 'vout', seed: 42 })!;
    assert.deepEqual(first, again);
    const seen = new Set<string>();
    for (let seed = 1; seed <= 40; seed += 1) {
      seen.add(
        JSON.stringify(
          generateProblem({ template: 'voltage-divider', unknown: 'vout', seed })!.values,
        ),
      );
    }
    assert.ok(seen.size > 20);
  });

  it('uses values a textbook would: preferred resistors, round voltages', () => {
    for (let seed = 1; seed <= 30; seed += 1) {
      const p = generateProblem({ template: 'voltage-divider', unknown: 'vout', seed })!;
      assert.ok([5, 6, 9, 10, 12, 15, 20, 24, 48].includes(p.values['vs']!));
      for (const key of ['r1', 'r2']) {
        const mantissa = p.values[key]! / 10 ** Math.floor(Math.log10(p.values[key]!));
        assert.ok(
          [1, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2].some(
            (m) => Math.abs(m - mantissa) < 1e-9,
          ),
          `${key} = ${p.values[key]}`,
        );
      }
    }
  });

  it('every template and unknown can be generated, solved and verified, for many seeds', () => {
    for (const template of TEMPLATES) {
      for (const unknown of template.unknowns) {
        for (let seed = 1; seed <= 15; seed += 1) {
          const p = generateProblem({ template: template.id, unknown: unknown.id, seed });
          assert.ok(p !== undefined, `${template.id}/${unknown.id}/${seed}`);
          const solved = solveProblem({
            template: p.template,
            unknown: p.unknown,
            values: p.values,
          });
          assert.equal(solved.status, 'ok', `${template.id}/${unknown.id}/${seed}`);
          assert.equal(
            solved.status === 'ok' && solved.verification.verified,
            true,
            `${template.id}/${unknown.id}/${seed}`,
          );
        }
      }
    }
  });

  it('the statement names the values and what to find; the answer is not in it', () => {
    const p = generateProblem({ template: 'series-parallel', unknown: 'itotal', seed: 3 })!;
    assert.match(p.statement, /R1 = /);
    assert.equal(p.find.unit, 'A');
    const solved = solveProblem({ template: p.template, unknown: p.unknown, values: p.values });
    assert.equal(solved.status === 'ok' && p.statement.includes(answerText(solved.answer)), false);
  });

  it('skips seeds whose answer would be zero (a balanced bridge)', () => {
    for (let seed = 1; seed <= 200; seed += 1) {
      const p = generateProblem({ template: 'wheatstone-bridge', unknown: 'vbc', seed })!;
      const solved = solveProblem({ template: p.template, unknown: p.unknown, values: p.values });
      assert.ok(solved.status === 'ok' && Math.abs(solved.answer.value) > 1e-9);
    }
  });

  it('returns nothing for an unknown template or quantity', () => {
    assert.equal(generateProblem({ template: 'nope', unknown: 'x', seed: 1 }), undefined);
    assert.equal(
      generateProblem({ template: 'voltage-divider', unknown: 'x', seed: 1 }),
      undefined,
    );
  });

  it('lists every topic', () => {
    const topics = practiceTopics();
    assert.equal(
      topics.length,
      TEMPLATES.reduce((n, t) => n + t.unknowns.length, 0),
    );
    assert.ok(topics.every((t) => t.label !== '' && t.templateName !== ''));
  });
});

describe('marking a practice problem', () => {
  const ref = { template: 'voltage-divider', unknown: 'vout', seed: 5 };

  it("marks the solver's own answer correct, in any form a student might type it", () => {
    const p = generateProblem(ref)!;
    const solved = solveProblem({ template: p.template, unknown: p.unknown, values: p.values });
    assert.equal(solved.status, 'ok');
    if (solved.status !== 'ok') return;
    for (const text of [
      String(solved.answer.value),
      answerText(solved.answer),
      `${solved.answer.value} V`,
    ]) {
      assert.equal(markPractice(ref, text)!.marking.status, 'correct', text);
    }
  });

  it('marks a wrong answer wrong, and does not include the solution unless asked', () => {
    const wrong = markPractice(ref, '1000')!;
    assert.equal(wrong.marking.status, 'incorrect');
    assert.equal('solution' in wrong, false);
    const revealed = markPractice(ref, '1000', { reveal: true })!;
    assert.equal(revealed.solution?.status, 'ok');
    assert.equal(revealed.solution?.verification.verified, true);
  });

  it('gives the sign and prefix hints', () => {
    const p = generateProblem(ref)!;
    const solved = solveProblem({ template: p.template, unknown: p.unknown, values: p.values });
    if (solved.status !== 'ok') return assert.fail();
    const sign = markPractice(ref, String(-solved.answer.value))!.marking;
    assert.ok(sign.status === 'incorrect' && sign.kind === 'sign');
    const prefix = markPractice(ref, String(solved.answer.value * 1000))!.marking;
    assert.ok(prefix.status === 'incorrect' && prefix.kind === 'prefix');
  });

  it('does not mark a problem that does not exist', () => {
    assert.equal(markPractice({ template: 'nope', unknown: 'x', seed: 1 }, '5'), undefined);
  });
});

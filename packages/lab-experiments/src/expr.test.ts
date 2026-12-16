import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ExprError,
  MAX_EXPRESSION_LENGTH,
  MissingValue,
  evaluate,
  namesIn,
  parse,
  stringsIn,
} from './expr.ts';
import type { Env } from './expr.ts';

const env: Env = {
  vars: { a: 3, b: 4 },
  fns: { hyp: (x, y) => Math.hypot(Number(x), Number(y)), name: () => 7 },
};
const run = (text: string): number => evaluate(parse(text), env);

describe('the expression language', () => {
  it('does arithmetic with the usual order, brackets, a minus sign and powers', () => {
    assert.equal(run('1 + 2 * 3'), 7);
    assert.equal(run('(1 + 2) * 3'), 9);
    assert.equal(run('-a + b'), 1);
    assert.equal(run('2 ^ 3 ^ 2'), 512);
    assert.equal(run('-2 ^ 2'), -4);
    assert.equal(run('10 / 4 - 1'), 1.5);
    assert.equal(run('1e3 + .5 + 2.'), 1002.5);
    assert.equal(run('--a'), 3);
  });

  it('calls the functions it is given, with numbers and quoted names', () => {
    assert.equal(run('hyp(a, b)'), 5);
    assert.equal(run("name('R1.A')"), 7);
    assert.equal(run('hyp(a + 0, b * 1) * 2'), 10);
    assert.equal(run('name()'), 7);
  });

  it('lists the names and the quoted strings in an expression', () => {
    const node = parse("hyp(a, 2) + name('R1.A') * -b");
    assert.deepEqual(namesIn(node), { vars: ['a', 'b'], calls: ['hyp', 'name'] });
    assert.deepEqual(stringsIn(node), ['R1.A']);
  });

  it('refuses what is not an expression, and says where it went wrong', () => {
    for (const bad of [
      '1 +',
      '(1',
      '1 2',
      'a )',
      '1 $ 2',
      "'open",
      '',
      '*3',
      'f(1,',
      '1..2.3',
      'f(,)',
    ]) {
      assert.throws(() => parse(bad), ExprError, bad);
    }
  });

  it('refuses a name with no value, a function it does not have, and a word in a sum', () => {
    assert.throws(() => run('c + 1'), MissingValue);
    assert.throws(() => run('missing(1)'), /not a function/);
    assert.throws(() => run("'a' + 1"), /word/);
    assert.throws(() => evaluate(parse("'a'"), env), /word/);
    // A name of the language of objects is not a function: nothing is reached through the prototype.
    assert.throws(() => run('constructor(1)'), /not a function/);
    assert.throws(() => run('toString(1)'), /not a function/);
  });

  it('is limited in length and in depth, and never evaluates code', () => {
    assert.throws(() => parse('1+'.repeat(MAX_EXPRESSION_LENGTH)), /too long/);
    assert.throws(() => parse('('.repeat(60) + '1' + ')'.repeat(60)), /deeply/);
    assert.throws(() => parse('process.exit(1)'), ExprError);
    assert.throws(() => run('globalThis'), MissingValue);
    assert.throws(() => parse('a; b'), ExprError);
  });
});

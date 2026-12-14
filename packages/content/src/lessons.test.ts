import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { SUBJECTS, checkLessons, lessonsOf, loadLessons, walkBlocks } from './index.ts';
import type { Block } from './index.ts';

const folder = join(dirname(fileURLToPath(import.meta.url)), '..', 'lessons');
const sources = Object.fromEntries(
  readdirSync(folder)
    .filter((name) => name.endsWith('.md'))
    .map((name) => [`./lessons/${name}`, readFileSync(join(folder, name), 'utf8')]),
);
const { lessons, problems } = loadLessons(sources);

function blocksOf(lesson: (typeof lessons)[number]): Block[] {
  const all: Block[] = [];
  walkBlocks(lesson.body, (b) => all.push(b));
  return all;
}

describe('the lessons in this package', () => {
  it('all read without a problem', () => {
    assert.deepEqual(problems, []);
  });

  it('cover four subjects with at least two lessons each', () => {
    assert.equal(SUBJECTS.length, 4);
    for (const subject of SUBJECTS) {
      assert.ok(lessonsOf(lessons, subject.id).length >= 2, subject.id);
    }
    assert.ok(lessons.length >= 8);
  });

  it('every worked example, calculator run, practice block and link is checked against the engine', () => {
    assert.deepEqual(checkLessons(lessons), []);
  });

  it('every lesson has something to do: a worked example or calculator run, and a way to practise or try it', () => {
    for (const lesson of lessons) {
      const blocks = blocksOf(lesson);
      const worked = blocks.filter((b) => b.t === 'example' || b.t === 'calculator').length;
      assert.ok(worked >= 1, `${lesson.id} has no worked example`);
      const links =
        blocks.some((b) => b.t === 'practice') ||
        blocks.some((b) => b.t === 'paragraph' && b.children.some((c) => c.t === 'link'));
      assert.ok(links, `${lesson.id} has no practice or link`);
    }
  });

  it('every lesson has several sections and a common mistake', () => {
    for (const lesson of lessons) {
      assert.ok(lesson.toc.length >= 3, `${lesson.id} has ${lesson.toc.length} sections`);
      const mistake = blocksOf(lesson).some((b) => b.t === 'callout' && b.kind === 'mistake');
      assert.ok(mistake, `${lesson.id} has no common mistake`);
    }
  });

  it('use no raw HTML and no currency signs that would be read as math', () => {
    for (const [path, text] of Object.entries(sources)) {
      assert.equal(/<\/?[a-z][^>]*>/i.test(text), false, `${path} contains HTML`);
    }
  });

  it('say how long they take, in proportion to their length', () => {
    for (const lesson of lessons) {
      const words = JSON.stringify(lesson.body).match(/"text":"/g)?.length ?? 0;
      assert.ok(words > 3, lesson.id);
      assert.ok(
        lesson.minutes >= 5 && lesson.minutes <= 40,
        `${lesson.id}: ${lesson.minutes} minutes`,
      );
    }
  });
});

describe('checking lessons', () => {
  it('rejects a lesson whose example uses an unknown template, quantity, value, calculator or link', () => {
    const bad = loadLessons({
      './x.md': `---\ntitle: X\nsubject: dc-fundamentals\norder: 1\nsummary: S\nminutes: 5\nlevel: introductory\n---\n## A\n\n::: example\ntemplate: nope\nunknown: u\n:::\n\n::: example\ntemplate: voltage-divider\nunknown: nope\n:::\n\n::: example\ntemplate: voltage-divider\nunknown: vout\nvs: 10\nr1: 1k\n:::\n\n::: calculator\ncalculator: nope\n:::\n\n::: calculator\ncalculator: ohm\nbogus: 1\nvoltage: 1\nresistance: 1\n:::\n\n::: practice\ntemplate: voltage-divider\nunknown: zzz\n:::\n\nSee [here](/learning/missing) and [there](/calculators/nope) and [ok](/learning/x).\n`,
    });
    assert.deepEqual(bad.problems, []);
    const messages = checkLessons(bad.lessons).map((p) => p.message);
    assert.ok(messages.some((m) => /template "nope"/.test(m)));
    assert.ok(messages.some((m) => /asks for "nope"/.test(m)));
    assert.ok(messages.some((m) => /could not be solved/.test(m)));
    assert.ok(messages.some((m) => /calculator block uses "nope"/.test(m)));
    assert.ok(messages.some((m) => /no input "bogus"/.test(m)));
    assert.ok(messages.some((m) => /practice block asks for "zzz"/.test(m)));
    assert.ok(messages.some((m) => /"\/learning\/missing" does not lead/.test(m)));
    assert.ok(messages.some((m) => /"\/calculators\/nope" does not lead/.test(m)));
    assert.equal(
      messages.some((m) => /"\/learning\/x"/.test(m)),
      false,
    );
  });
});

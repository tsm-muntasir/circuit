import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseFrontMatter } from './frontMatter.ts';
import { loadLesson, loadLessons, neighbours } from './lessons.ts';
import { inlineText, parseInline, parseMarkdown, slugify } from './markdown.ts';

const inline = (text: string) => {
  const problems: { line: number; message: string }[] = [];
  return { nodes: parseInline(text, 1, problems), problems };
};

describe('inline formatting', () => {
  it('reads bold, italic, code and math', () => {
    const { nodes } = inline('A **strong** and *slanted* word, `code` and $V = I R$.');
    assert.deepEqual(
      nodes.map((n) => n.t),
      ['text', 'strong', 'text', 'em', 'text', 'code', 'text', 'math', 'text'],
    );
    assert.deepEqual(nodes[7], { t: 'math', latex: 'V = I R' });
    assert.deepEqual(nodes[5], { t: 'code', text: 'code' });
  });

  it('nests emphasis inside strong, and treats an unmatched marker as text', () => {
    assert.deepEqual(inline('**a *b* c**').nodes, [
      {
        t: 'strong',
        children: [
          { t: 'text', text: 'a ' },
          { t: 'em', children: [{ t: 'text', text: 'b' }] },
          { t: 'text', text: ' c' },
        ],
      },
    ]);
    assert.deepEqual(inline('2 * 3').nodes, [{ t: 'text', text: '2 * 3' }]);
    assert.deepEqual(inline('a $ alone').nodes, [{ t: 'text', text: 'a $ alone' }]);
    assert.deepEqual(inline('snake_case_name').nodes, [{ t: 'text', text: 'snake_case_name' }]);
  });

  it('keeps LaTeX intact, including braces, backslashes and underscores', () => {
    const { nodes } = inline('$\\frac{V_{in}}{R_1 + R_2}$');
    assert.deepEqual(nodes, [{ t: 'math', latex: '\\frac{V_{in}}{R_1 + R_2}' }]);
  });

  it('escapes with a backslash', () => {
    assert.equal(
      inlineText(inline('costs \\$5 and \\*not italic\\*').nodes),
      'costs $5 and *not italic*',
    );
  });

  it('accepts links inside the site and to https, and refuses everything else', () => {
    const ok = inline(
      'See [the calculator](/calculators/ohm) and [a source](https://example.org/page).',
    );
    assert.equal(ok.problems.length, 0);
    assert.equal(ok.nodes.filter((n) => n.t === 'link').length, 2);
    for (const href of [
      'javascript:alert(1)',
      'http://insecure.example',
      '//evil.example',
      'data:text/html,x',
      'mailto:a@b.c',
    ]) {
      const bad = inline(`[x](${href})`);
      assert.equal(bad.problems.length, 1, href);
      assert.equal(
        bad.nodes.some((n) => n.t === 'link'),
        false,
        href,
      );
    }
  });

  it('never produces HTML: markup in text stays text', () => {
    const { nodes } = inline('<script>alert(1)</script> <b>bold</b>');
    assert.deepEqual(nodes, [{ t: 'text', text: '<script>alert(1)</script> <b>bold</b>' }]);
  });
});

describe('blocks', () => {
  it('reads headings with ids, paragraphs across lines, and lists', () => {
    const { blocks, problems } = parseMarkdown(
      [
        '## First section',
        '',
        'Line one',
        'line two.',
        '',
        '- apple',
        '- pear',
        '  with a continuation',
        '',
        '1. one',
        '2. two',
        '',
        '### Sub',
        '## First section',
      ].join('\n'),
    );
    assert.deepEqual(problems, []);
    assert.equal(blocks[0]!.t, 'heading');
    assert.deepEqual(
      blocks.filter((b) => b.t === 'heading').map((b) => b.t === 'heading' && b.id),
      ['first-section', 'sub', 'first-section-2'],
    );
    const paragraph = blocks[1];
    assert.ok(paragraph?.t === 'paragraph');
    assert.equal(inlineText(paragraph.children), 'Line one line two.');
    const lists = blocks.flatMap((b) => (b.t === 'list' ? [b] : []));
    assert.equal(lists.length, 2);
    assert.equal(lists[0]?.items.length, 2);
    assert.equal(inlineText(lists[0]!.items[1]!), 'pear with a continuation');
    assert.equal(lists[0]?.ordered, false);
    assert.equal(lists[1]?.ordered, true);
  });

  it('reads display math on one line or several', () => {
    const { blocks } = parseMarkdown(
      ['$$V = I R$$', '', '$$', '\\frac{a}{b}', '= c', '$$'].join('\n'),
    );
    assert.deepEqual(blocks, [
      { t: 'math', latex: 'V = I R' },
      { t: 'math', latex: '\\frac{a}{b}\n= c' },
    ]);
  });

  it('reads callouts with their own blocks, and > as a note', () => {
    const { blocks, problems } = parseMarkdown(
      [
        '::: mistake',
        'Forgetting the **units**.',
        '',
        '- first',
        ':::',
        '',
        '> Remember this.',
      ].join('\n'),
    );
    assert.deepEqual(problems, []);
    const [first, second] = blocks;
    assert.ok(first?.t === 'callout' && second?.t === 'callout');
    assert.equal(first.kind, 'mistake');
    assert.equal(first.children.length, 2);
    assert.equal(second.kind, 'note');
  });

  it('reads an example with engineering values, a practice link and a calculator run', () => {
    const { blocks, problems } = parseMarkdown(
      [
        '::: example',
        'template: voltage-divider',
        'unknown: vout',
        'vs: 12',
        'r1: 4.7k',
        'r2: 10k',
        ':::',
        '',
        '::: practice',
        'template: voltage-divider',
        'unknown: vout',
        ':::',
        '',
        '::: calculator',
        'calculator: ohm',
        'voltage: 12',
        'resistance: 470',
        ':::',
      ].join('\n'),
    );
    assert.deepEqual(problems, []);
    assert.deepEqual(blocks[0], {
      t: 'example',
      example: {
        template: 'voltage-divider',
        unknown: 'vout',
        values: { vs: 12, r1: 4700, r2: 10000 },
      },
    });
    assert.deepEqual(blocks[1], { t: 'practice', template: 'voltage-divider', unknown: 'vout' });
    assert.deepEqual(blocks[2], {
      t: 'calculator',
      run: { calculator: 'ohm', inputs: { voltage: '12', resistance: '470' } },
    });
  });

  it('reports problems with the line number, and keeps going', () => {
    const { problems } = parseMarkdown(
      [
        '# Not allowed',
        '',
        '::: example',
        'template: x',
        ':::',
        '',
        '::: mystery',
        'a',
        ':::',
        '',
        '::: example',
        'template: t',
        'unknown: u',
        'r1: lots',
        ':::',
        '',
        '::: note',
        'never closed',
      ].join('\n'),
    );
    const lines = problems.map((p) => p.line);
    assert.deepEqual(lines, [1, 3, 7, 14, 17]);
    assert.match(problems[0]!.message, /##/);
    assert.match(problems[1]!.message, /needs "template:" and "unknown:"/);
    assert.match(problems[2]!.message, /Unknown block/);
    assert.match(problems[3]!.message, /r1: /);
    assert.match(problems[4]!.message, /never closed/);
  });

  it('refuses nested blocks', () => {
    const { problems } = parseMarkdown(['::: note', '::: mistake', 'x', ':::', ':::'].join('\n'));
    assert.ok(problems.some((p) => /nested/.test(p.message)));
  });

  it('slugs headings', () => {
    assert.equal(slugify("Thevenin's theorem: a first look"), 'thevenin-s-theorem-a-first-look');
    assert.equal(slugify('???'), 'section');
  });
});

describe('front matter and lessons', () => {
  const lesson = (extra = '', body = '## Section\n\nText.') =>
    `---\ntitle: A lesson\nsubject: dc-fundamentals\norder: 1\nsummary: What it is about.\nminutes: 10\nlevel: introductory\n${extra}---\n${body}\n`;

  it('reads key: value lines and returns the body and the line offset', () => {
    const fm = parseFrontMatter('---\ntitle: One\nsummary: Two: with a colon\n---\nBody here');
    assert.ok(!('error' in fm));
    if ('error' in fm) return;
    assert.deepEqual(fm.data, { title: 'One', summary: 'Two: with a colon' });
    assert.equal(fm.body, 'Body here');
    assert.equal(fm.offset, 4);
  });

  it('refuses missing, unclosed, malformed and repeated front matter', () => {
    assert.ok('error' in parseFrontMatter('no front matter'));
    assert.ok('error' in parseFrontMatter('---\ntitle: x\n'));
    assert.ok('error' in parseFrontMatter('---\nnot a pair\n---\n'));
    assert.ok('error' in parseFrontMatter('---\na: 1\na: 2\n---\n'));
  });

  it('loads a good lesson with its table of contents', () => {
    const { lesson: loaded, problems } = loadLesson(
      './lessons/ohms-law.md',
      lesson('', '## One\n\ntext\n\n### Two\n\ntext'),
    );
    assert.deepEqual(problems, []);
    assert.equal(loaded?.id, 'ohms-law');
    assert.deepEqual(loaded?.toc, [
      { id: 'one', level: 2, title: 'One' },
      { id: 'two', level: 3, title: 'Two' },
    ]);
  });

  it('says what is wrong with the metadata', () => {
    const bad = loadLesson(
      './Bad_Name.md',
      '---\ntitle: T\nsubject: nope\norder: zero\nsummary: S\nminutes: 500\nlevel: expert\n---\n## x\n\ny',
    );
    const messages = bad.problems.map((p) => p.message).join('\n');
    assert.match(messages, /file name/);
    assert.match(messages, /subject "nope"/);
    assert.match(messages, /"order"/);
    assert.match(messages, /"minutes"/);
    assert.match(messages, /"level"/);
    assert.equal(bad.lesson, undefined);
  });

  it('reports a body error against its line in the file', () => {
    const { problems } = loadLesson('./a.md', lesson('', '## ok\n\n[bad](javascript:x)'));
    assert.equal(problems.length, 1);
    assert.equal(problems[0]!.line, 11);
  });

  it('orders lessons by subject and position, and finds neighbours', () => {
    const make = (id: string, subject: string, order: number) =>
      [
        `./${id}.md`,
        lesson('', '## x\n\ny')
          .replace('subject: dc-fundamentals', `subject: ${subject}`)
          .replace('order: 1', `order: ${order}`),
      ] as const;
    const { lessons, problems } = loadLessons(
      Object.fromEntries([
        make('c', 'ac-circuits', 1),
        make('b', 'dc-fundamentals', 2),
        make('a', 'dc-fundamentals', 1),
      ]),
    );
    assert.deepEqual(problems, []);
    assert.deepEqual(
      lessons.map((l) => l.id),
      ['a', 'b', 'c'],
    );
    assert.equal(neighbours(lessons, 'a').next?.id, 'b');
    assert.equal(neighbours(lessons, 'b').previous?.id, 'a');
    assert.equal(neighbours(lessons, 'b').next, undefined);
    assert.deepEqual(neighbours(lessons, 'zzz'), {});
  });

  it('refuses two lessons at the same position and two files with the same id', () => {
    const make = (path: string, order: number) =>
      [path, lesson('', '## x\n\ny').replace('order: 1', `order: ${order}`)] as const;
    const same = loadLessons(Object.fromEntries([make('./a.md', 1), make('./b.md', 1)]));
    assert.ok(same.problems.some((p) => /same order/.test(p.message)));
    const twin = loadLessons(Object.fromEntries([make('./x/a.md', 1), make('./y/a.md', 2)]));
    assert.ok(twin.problems.some((p) => /same id|Two lessons/.test(p.message)));
  });
});

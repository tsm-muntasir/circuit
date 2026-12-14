import { parseFrontMatter } from './frontMatter.ts';
import { inlineText, parseMarkdown } from './markdown.ts';
import type { Block, LoadedLessons, Lesson, LessonProblem, Subject, TocEntry } from './types.ts';

/**
 * The subjects of the first lesson set. The other six of the ten in the master prompt come later: the lesson
 * format and the checks are the same, so adding one is adding files.
 */
export const SUBJECTS: readonly Subject[] = [
  {
    id: 'dc-fundamentals',
    title: 'DC circuit fundamentals',
    summary:
      "Voltage, current and resistance, Ohm's law, series and parallel circuits, dividers, and Kirchhoff's laws.",
    order: 1,
  },
  {
    id: 'network-theorems',
    title: 'Network theorems',
    summary:
      "Thevenin's theorem, superposition and maximum power transfer: ways to make a hard circuit easy.",
    order: 2,
  },
  {
    id: 'ac-circuits',
    title: 'AC circuits',
    summary: 'Sinusoids and phasors, impedance, AC power and the power factor, resonance.',
    order: 3,
  },
  {
    id: 'transients',
    title: 'Transients',
    summary:
      'What happens in the moments after a switch closes: time constants, charging and discharging.',
    order: 4,
  },
];

export const LESSON_LEVELS = ['introductory', 'intermediate'] as const;
const LEVELS = LESSON_LEVELS;

function tocOf(blocks: Block[]): TocEntry[] {
  return blocks.flatMap((block) =>
    block.t === 'heading'
      ? [{ id: block.id, level: block.level, title: inlineText(block.children) }]
      : [],
  );
}

/** Read one lesson file. The file name, without folders and extension, is the lesson's id. */
export function loadLesson(
  path: string,
  source: string,
): { lesson?: Lesson; problems: LessonProblem[] } {
  const id = path.replace(/^.*\//, '').replace(/\.md$/, '');
  const problems: LessonProblem[] = [];
  const problem = (line: number, message: string): void => {
    problems.push({ lesson: id, line, message });
  };
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) {
    problem(1, `The file name "${id}" must be lower case words joined by hyphens.`);
  }

  const front = parseFrontMatter(source);
  if ('error' in front) {
    problem(1, front.error);
    return { problems };
  }
  const { data } = front;
  const need = (key: string): string => {
    const value = data[key];
    if (value === undefined || value === '') {
      problem(1, `The front matter needs "${key}".`);
      return '';
    }
    return value;
  };
  const title = need('title');
  const subject = need('subject');
  const summary = need('summary');
  const order = Number(need('order'));
  const minutes = Number(need('minutes'));
  const level = need('level');
  if (subject !== '' && !SUBJECTS.some((s) => s.id === subject))
    problem(1, `The subject "${subject}" does not exist.`);
  if (!Number.isInteger(order) || order < 1) problem(1, '"order" must be a whole number from 1.');
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 120)
    problem(1, '"minutes" must be a whole number from 1 to 120.');
  if (level !== '' && !(LEVELS as readonly string[]).includes(level))
    problem(1, `"level" must be one of ${LEVELS.join(', ')}.`);

  const parsed = parseMarkdown(front.body, front.offset + 1);
  for (const p of parsed.problems) problem(p.line, p.message);
  if (parsed.blocks.length === 0) problem(front.offset + 1, 'The lesson has no content.');
  if (problems.length > 0) return { problems };

  return {
    lesson: {
      id,
      title,
      subject,
      order,
      summary,
      minutes,
      level: level as Lesson['level'],
      body: parsed.blocks,
      toc: tocOf(parsed.blocks),
    },
    problems,
  };
}

/** Read every lesson. Keys are file paths. The result is ordered by subject, then by the lesson's order. */
export function loadLessons(sources: Readonly<Record<string, string>>): LoadedLessons {
  const lessons: Lesson[] = [];
  const problems: LessonProblem[] = [];
  const seen = new Set<string>();
  for (const [path, source] of Object.entries(sources)) {
    const result = loadLesson(path, source);
    problems.push(...result.problems);
    if (result.lesson === undefined) continue;
    if (seen.has(result.lesson.id)) {
      problems.push({ lesson: result.lesson.id, line: 1, message: 'Two lessons have this id.' });
      continue;
    }
    seen.add(result.lesson.id);
    lessons.push(result.lesson);
  }
  const subjectOrder = (id: string): number => SUBJECTS.find((s) => s.id === id)?.order ?? 99;
  lessons.sort(
    (a, b) =>
      subjectOrder(a.subject) - subjectOrder(b.subject) ||
      a.order - b.order ||
      a.id.localeCompare(b.id),
  );
  // Two lessons of one subject may not share a position.
  for (let k = 1; k < lessons.length; k += 1) {
    const a = lessons[k - 1]!;
    const b = lessons[k]!;
    if (a.subject === b.subject && a.order === b.order) {
      problems.push({
        lesson: b.id,
        line: 1,
        message: `"${a.id}" and "${b.id}" have the same order in ${a.subject}.`,
      });
    }
  }
  return { lessons, problems };
}

export function lessonsOf(lessons: readonly Lesson[], subject: string): Lesson[] {
  return lessons.filter((l) => l.subject === subject);
}

/** The lessons before and after this one in the reading order, within its subject. */
export function neighbours(
  lessons: readonly Lesson[],
  id: string,
): { previous?: Lesson; next?: Lesson } {
  const lesson = lessons.find((l) => l.id === id);
  if (lesson === undefined) return {};
  const same = lessonsOf(lessons, lesson.subject);
  const index = same.findIndex((l) => l.id === id);
  return {
    ...(index > 0 && { previous: same[index - 1]! }),
    ...(index < same.length - 1 && { next: same[index + 1]! }),
  };
}

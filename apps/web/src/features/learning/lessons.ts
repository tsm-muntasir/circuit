import { loadLessons } from '@eee/content';

/**
 * Every lesson file, read at build time. The files are Markdown in `packages/content/lessons`. A test requires
 * that none of them has a problem, so a bad lesson fails the build before it reaches a student.
 */
const sources = import.meta.glob('../../../../../packages/content/lessons/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

export const { lessons: LESSONS, problems: LESSON_PROBLEMS } = loadLessons(sources);

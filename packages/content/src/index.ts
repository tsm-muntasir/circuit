/**
 * Public API of @eee/content: the lesson format, its reader, and the checks that tie lessons to the
 * solver and the calculators. The lessons themselves are Markdown files in `lessons/`.
 */
export { CALCULATOR_IDS, checkLessons, inlinesOf, linkIsValid, walkBlocks } from './check.ts';
export { parseFrontMatter } from './frontMatter.ts';
export type { FrontMatter } from './frontMatter.ts';
export {
  LESSON_LEVELS,
  SUBJECTS,
  lessonsOf,
  loadLesson,
  loadLessons,
  neighbours,
} from './lessons.ts';
export { inlineText, parseInline, parseMarkdown, slugify } from './markdown.ts';
export type { MarkdownProblem, ParsedMarkdown } from './markdown.ts';
export type {
  Block,
  CalculatorSpec,
  CalloutKind,
  ExampleSpec,
  Inline,
  Lesson,
  LessonProblem,
  LoadedLessons,
  Subject,
  TocEntry,
} from './types.ts';

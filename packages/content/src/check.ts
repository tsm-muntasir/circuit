import { CALCULATORS, findCalculator } from '@eee/calculators';
import { findTemplate, solveProblem } from '@eee/circuit-engine';
import type { Block, Inline, Lesson, LessonProblem } from './types.ts';

/**
 * Checks of lessons against the rest of the platform. They run in CI, so a lesson that refers to a circuit
 * template or calculator that does not exist, or a worked example the engine cannot solve and verify, fails the build
 * instead of reaching a student.
 */

function walkInline(inlines: Inline[], visit: (inline: Inline) => void): void {
  for (const inline of inlines) {
    visit(inline);
    if (inline.t === 'strong' || inline.t === 'em' || inline.t === 'link')
      walkInline(inline.children, visit);
  }
}

export function walkBlocks(blocks: Block[], visit: (block: Block) => void): void {
  for (const block of blocks) {
    visit(block);
    if (block.t === 'callout') walkBlocks(block.children, visit);
  }
}

/** Every piece of inline content in a lesson. */
export function inlinesOf(block: Block): Inline[][] {
  switch (block.t) {
    case 'heading':
    case 'paragraph':
      return [block.children];
    case 'list':
      return block.items;
    default:
      return [];
  }
}

/** Where a link may point inside the site. */
export function linkIsValid(href: string, lessons: readonly Lesson[]): boolean {
  if (href.startsWith('https://')) return true;
  const path = href.split(/[?#]/)[0]!;
  if (
    path === '/designer' ||
    path === '/practice' ||
    path === '/learning' ||
    path === '/solver' ||
    path === '/calculators'
  )
    return true;
  const lesson = /^\/learning\/([a-z0-9-]+)$/.exec(path);
  if (lesson !== null) return lessons.some((l) => l.id === lesson[1]);
  const calculator = /^\/calculators\/([a-z0-9-]+)$/.exec(path);
  if (calculator !== null) return findCalculator(calculator[1]!) !== undefined;
  return false;
}

export function checkLessons(lessons: readonly Lesson[]): LessonProblem[] {
  const problems: LessonProblem[] = [];
  for (const lesson of lessons) {
    const problem = (message: string): void => {
      problems.push({ lesson: lesson.id, line: 0, message });
    };
    walkBlocks(lesson.body, (block) => {
      if (block.t === 'example') {
        const { template, unknown, values } = block.example;
        const t = findTemplate(template);
        if (t === undefined)
          return problem(`An example uses the template "${template}", which does not exist.`);
        if (!t.unknowns.some((u) => u.id === unknown))
          return problem(`An example asks for "${unknown}", which ${template} cannot find.`);
        const result = solveProblem({ template, unknown, values });
        if (result.status !== 'ok') {
          return problem(
            `The example ${template}/${unknown} could not be solved: ${result.status === 'invalid' ? result.errors.map((e) => e.message).join(' ') : result.reasons.join(' ')}`,
          );
        }
        if (!result.verification.verified)
          problem(`The example ${template}/${unknown} was solved but not verified.`);
      } else if (block.t === 'practice') {
        const t = findTemplate(block.template);
        if (t === undefined)
          problem(`A practice block uses the template "${block.template}", which does not exist.`);
        else if (!t.unknowns.some((u) => u.id === block.unknown))
          problem(
            `A practice block asks for "${block.unknown}", which ${block.template} cannot find.`,
          );
      } else if (block.t === 'calculator') {
        const calculator = findCalculator(block.run.calculator);
        if (calculator === undefined)
          return problem(
            `A calculator block uses "${block.run.calculator}", which does not exist.`,
          );
        const keys = new Set(calculator.inputs.map((f) => f.key));
        for (const key of Object.keys(block.run.inputs)) {
          if (!keys.has(key)) problem(`The calculator ${calculator.id} has no input "${key}".`);
        }
        const result = calculator.calculate({
          ...Object.fromEntries(
            calculator.inputs.flatMap((f) =>
              f.defaultValue === undefined ? [] : [[f.key, f.defaultValue]],
            ),
          ),
          ...block.run.inputs,
        });
        if (!result.ok)
          problem(
            `The calculator ${calculator.id} refused the lesson's inputs: ${result.errors.map((e) => e.message).join(' ')}`,
          );
        else if (!result.verification.verified)
          problem(
            `The calculator ${calculator.id} gave an unverified result for the lesson's inputs.`,
          );
      }
      for (const inlines of inlinesOf(block)) {
        walkInline(inlines, (inline) => {
          if (inline.t === 'link' && !linkIsValid(inline.href, lessons))
            problem(`The link "${inline.href}" does not lead anywhere.`);
        });
      }
    });
  }
  return problems;
}

/** The names of the calculators, for authors. */
export const CALCULATOR_IDS: readonly string[] = CALCULATORS.map((c) => c.id);

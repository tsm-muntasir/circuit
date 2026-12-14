/** The parsed form of a lesson. The web app renders this tree as React elements. No HTML is ever produced from lesson text. */

export type Inline =
  | { t: 'text'; text: string }
  | { t: 'code'; text: string }
  | { t: 'strong'; children: Inline[] }
  | { t: 'em'; children: Inline[] }
  | { t: 'math'; latex: string }
  | { t: 'link'; href: string; children: Inline[] };

export type CalloutKind = 'definition' | 'mistake' | 'note' | 'application';

/** A worked example the engine solves: a circuit template, the values, and the quantity to find. */
export interface ExampleSpec {
  template: string;
  unknown: string;
  values: Record<string, number>;
}

/** A calculator run with given inputs, whose output is shown in the lesson. */
export interface CalculatorSpec {
  calculator: string;
  inputs: Record<string, string>;
}

export type Block =
  | { t: 'heading'; level: 2 | 3 | 4; id: string; children: Inline[] }
  | { t: 'paragraph'; children: Inline[] }
  | { t: 'list'; ordered: boolean; items: Inline[][] }
  | { t: 'math'; latex: string }
  | { t: 'callout'; kind: CalloutKind; children: Block[] }
  | { t: 'example'; example: ExampleSpec }
  | { t: 'calculator'; run: CalculatorSpec }
  | { t: 'practice'; template: string; unknown: string };

export interface Subject {
  id: string;
  title: string;
  summary: string;
  order: number;
}

export interface TocEntry {
  id: string;
  level: 2 | 3 | 4;
  title: string;
}

export interface Lesson {
  /** From the file name, for example `thevenin`. */
  id: string;
  title: string;
  subject: string;
  order: number;
  summary: string;
  minutes: number;
  level: 'introductory' | 'intermediate';
  body: Block[];
  toc: TocEntry[];
}

export interface LessonProblem {
  lesson: string;
  line: number;
  message: string;
}

export interface LoadedLessons {
  lessons: Lesson[];
  problems: LessonProblem[];
}

import { parseValue } from '@eee/circuit-engine';
import type { Block, CalloutKind, ExampleSpec, Inline } from './types.ts';

/**
 * A small Markdown reader for lessons. It reads only what lessons use, and produces a typed tree, never HTML:
 *
 *   headings (## and ###), paragraphs, bullet and numbered lists, > notes,
 *   **bold**, *italic*, `code`, $inline math$, $$ display math $$, [links](/inside or https://outside),
 *   and ::: directives for callouts, worked examples, calculator runs and practice links.
 *
 * Anything it does not understand is reported with its line number, so an author finds out when the file is
 * checked, not when a student reads it.
 */

export interface MarkdownProblem {
  line: number;
  message: string;
}

export interface ParsedMarkdown {
  blocks: Block[];
  problems: MarkdownProblem[];
}

const CALLOUTS: readonly CalloutKind[] = ['definition', 'mistake', 'note', 'application'];

export function slugify(text: string): string {
  const slug = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug === '' ? 'section' : slug;
}

function isAllowedLink(href: string): boolean {
  return (
    /^\/(?!\/)[A-Za-z0-9\-._~/?=&#%]*$/.test(href) ||
    /^https:\/\/[A-Za-z0-9.-]+(\/[^\s)]*)?$/.test(href)
  );
}

/** Inline formatting. `line` is used for error messages. */
export function parseInline(text: string, line: number, problems: MarkdownProblem[]): Inline[] {
  const out: Inline[] = [];
  let buffer = '';
  const flush = (): void => {
    if (buffer !== '') out.push({ t: 'text', text: buffer });
    buffer = '';
  };
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === '\\' && i + 1 < text.length && '\\`*_$[]()'.includes(text[i + 1]!)) {
      buffer += text[i + 1];
      i += 2;
      continue;
    }
    if (ch === '`') {
      const end = text.indexOf('`', i + 1);
      if (end > i + 1) {
        flush();
        out.push({ t: 'code', text: text.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    if (ch === '$') {
      let end = i + 1;
      while (end < text.length && !(text[end] === '$' && text[end - 1] !== '\\')) end += 1;
      if (end < text.length && end > i + 1) {
        flush();
        out.push({ t: 'math', latex: text.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    if (ch === '*' && text[i + 1] === '*') {
      const end = text.indexOf('**', i + 2);
      if (end > i + 2) {
        flush();
        out.push({ t: 'strong', children: parseInline(text.slice(i + 2, end), line, problems) });
        i = end + 2;
        continue;
      }
    }
    if (ch === '*' || (ch === '_' && !/[A-Za-z0-9]/.test(text[i - 1] ?? ' '))) {
      const end = text.indexOf(ch, i + 1);
      if (
        end > i + 1 &&
        text[i + 1] !== ' ' &&
        !(ch === '_' && /[A-Za-z0-9]/.test(text[end + 1] ?? ' '))
      ) {
        flush();
        out.push({ t: 'em', children: parseInline(text.slice(i + 1, end), line, problems) });
        i = end + 1;
        continue;
      }
    }
    if (ch === '[') {
      const close = text.indexOf('](', i + 1);
      const end = close === -1 ? -1 : text.indexOf(')', close + 2);
      if (close > i + 1 && end > close + 2) {
        const href = text.slice(close + 2, end);
        const label = text.slice(i + 1, close);
        if (isAllowedLink(href)) {
          flush();
          out.push({ t: 'link', href, children: parseInline(label, line, problems) });
        } else {
          problems.push({
            line,
            message: `The link "${href}" is not allowed. Use a path inside the site, or an https:// address.`,
          });
          buffer += label;
        }
        i = end + 1;
        continue;
      }
    }
    buffer += ch;
    i += 1;
  }
  flush();
  return out;
}

interface Line {
  text: string;
  /** 1-based line number in the file. */
  no: number;
}

const DIRECTIVE = /^:::\s*([a-z]+)\s*$/;

/** `key: value` lines of a directive. */
function keyValues(
  lines: Line[],
  problems: MarkdownProblem[],
): Map<string, { value: string; line: number }> {
  const map = new Map<string, { value: string; line: number }>();
  for (const { text, no } of lines) {
    if (text.trim() === '') continue;
    const colon = text.indexOf(':');
    if (colon <= 0) {
      problems.push({ line: no, message: `"${text.trim()}" is not "key: value".` });
      continue;
    }
    const key = text.slice(0, colon).trim();
    if (map.has(key)) problems.push({ line: no, message: `"${key}" is given twice.` });
    map.set(key, { value: text.slice(colon + 1).trim(), line: no });
  }
  return map;
}

function parseExample(
  lines: Line[],
  at: number,
  problems: MarkdownProblem[],
): ExampleSpec | undefined {
  const pairs = keyValues(lines, problems);
  const template = pairs.get('template');
  const unknown = pairs.get('unknown');
  if (template === undefined || unknown === undefined) {
    problems.push({ line: at, message: 'An example needs "template:" and "unknown:".' });
    return undefined;
  }
  const values: Record<string, number> = {};
  for (const [key, { value, line }] of pairs) {
    if (key === 'template' || key === 'unknown') continue;
    const parsed = parseValue(value);
    if (!parsed.ok) {
      problems.push({ line, message: `${key}: ${parsed.error}.` });
      continue;
    }
    values[key] = parsed.value;
  }
  return { template: template.value, unknown: unknown.value, values };
}

function parseBlocks(
  lines: Line[],
  problems: MarkdownProblem[],
  ids: Set<string>,
  nested: boolean,
): Block[] {
  const blocks: Block[] = [];
  let i = 0;
  const isBlank = (l: Line): boolean => l.text.trim() === '';
  const startsSpecial = (l: Line): boolean =>
    /^#{1,4}\s/.test(l.text) ||
    /^\s*[-*]\s+/.test(l.text) ||
    /^\s*\d+\.\s+/.test(l.text) ||
    l.text.startsWith('>') ||
    l.text.trim().startsWith('$$') ||
    DIRECTIVE.test(l.text.trim());

  while (i < lines.length) {
    const current = lines[i]!;
    if (isBlank(current)) {
      i += 1;
      continue;
    }
    const trimmed = current.text.trim();

    const directive = DIRECTIVE.exec(trimmed);
    if (directive !== null) {
      const kind = directive[1]!;
      if (nested) {
        problems.push({ line: current.no, message: 'Blocks cannot be nested.' });
        break;
      }
      let end = i + 1;
      while (end < lines.length && lines[end]!.text.trim() !== ':::') end += 1;
      if (end >= lines.length) {
        problems.push({
          line: current.no,
          message: `The ::: ${kind} block is never closed with :::.`,
        });
        break;
      }
      const inner = lines.slice(i + 1, end);
      if ((CALLOUTS as readonly string[]).includes(kind)) {
        blocks.push({
          t: 'callout',
          kind: kind as CalloutKind,
          children: parseBlocks(inner, problems, ids, true),
        });
      } else if (kind === 'example') {
        const example = parseExample(inner, current.no, problems);
        if (example !== undefined) blocks.push({ t: 'example', example });
      } else if (kind === 'practice') {
        const pairs = keyValues(inner, problems);
        const template = pairs.get('template');
        const unknown = pairs.get('unknown');
        if (template === undefined || unknown === undefined) {
          problems.push({
            line: current.no,
            message: 'A practice block needs "template:" and "unknown:".',
          });
        } else {
          blocks.push({ t: 'practice', template: template.value, unknown: unknown.value });
        }
      } else if (kind === 'calculator') {
        const pairs = keyValues(inner, problems);
        const calculator = pairs.get('calculator');
        if (calculator === undefined) {
          problems.push({ line: current.no, message: 'A calculator block needs "calculator:".' });
        } else {
          const inputs: Record<string, string> = {};
          for (const [key, { value }] of pairs) if (key !== 'calculator') inputs[key] = value;
          blocks.push({ t: 'calculator', run: { calculator: calculator.value, inputs } });
        }
      } else {
        problems.push({ line: current.no, message: `Unknown block "::: ${kind}".` });
      }
      i = end + 1;
      continue;
    }

    if (trimmed.startsWith('$$')) {
      const single = /^\$\$(.+)\$\$$/.exec(trimmed);
      if (single !== null) {
        blocks.push({ t: 'math', latex: single[1]!.trim() });
        i += 1;
        continue;
      }
      const parts: string[] = [];
      const first = trimmed.slice(2).trim();
      if (first !== '') parts.push(first);
      let end = i + 1;
      while (end < lines.length && !lines[end]!.text.trim().endsWith('$$')) {
        parts.push(lines[end]!.text);
        end += 1;
      }
      if (end >= lines.length) {
        problems.push({
          line: current.no,
          message: 'Display math starting with $$ is never closed.',
        });
        break;
      }
      const last = lines[end]!.text.trim().slice(0, -2).trim();
      if (last !== '') parts.push(last);
      blocks.push({ t: 'math', latex: parts.join('\n').trim() });
      i = end + 1;
      continue;
    }

    const heading = /^(#{1,4})\s+(.*)$/.exec(current.text);
    if (heading !== null) {
      const hashes = heading[1]!.length;
      if (hashes === 1) {
        problems.push({
          line: current.no,
          message: 'Use ## for sections. The lesson title comes from the front matter.',
        });
      }
      const level = Math.min(4, Math.max(2, hashes)) as 2 | 3 | 4;
      const title = heading[2]!.trim();
      let id = slugify(title);
      for (let n = 2; ids.has(id); n += 1) id = `${slugify(title)}-${n}`;
      ids.add(id);
      blocks.push({ t: 'heading', level, id, children: parseInline(title, current.no, problems) });
      i += 1;
      continue;
    }

    if (trimmed.startsWith('>')) {
      const quoted: Line[] = [];
      while (i < lines.length && lines[i]!.text.trim().startsWith('>')) {
        quoted.push({ text: lines[i]!.text.trim().replace(/^>\s?/, ''), no: lines[i]!.no });
        i += 1;
      }
      blocks.push({
        t: 'callout',
        kind: 'note',
        children: parseBlocks(quoted, problems, ids, true),
      });
      continue;
    }

    const bullet = /^\s*[-*]\s+(.*)$/.exec(current.text);
    const numbered = /^\s*\d+\.\s+(.*)$/.exec(current.text);
    if (bullet !== null || numbered !== null) {
      const ordered = numbered !== null;
      const pattern = ordered ? /^\s*\d+\.\s+(.*)$/ : /^\s*[-*]\s+(.*)$/;
      const items: Inline[][] = [];
      while (i < lines.length) {
        const match = pattern.exec(lines[i]!.text);
        if (match === null) break;
        let text = match[1]!;
        const at = lines[i]!.no;
        i += 1;
        // A continuation is an indented line that is not a new item.
        while (
          i < lines.length &&
          /^\s{2,}\S/.test(lines[i]!.text) &&
          !pattern.test(lines[i]!.text)
        ) {
          text += ` ${lines[i]!.text.trim()}`;
          i += 1;
        }
        items.push(parseInline(text, at, problems));
      }
      blocks.push({ t: 'list', ordered, items });
      continue;
    }

    // A paragraph runs to the next blank line or the next block.
    const first = current.no;
    const parts: string[] = [];
    while (
      i < lines.length &&
      !isBlank(lines[i]!) &&
      (parts.length === 0 || !startsSpecial(lines[i]!))
    ) {
      parts.push(lines[i]!.text.trim());
      i += 1;
    }
    blocks.push({ t: 'paragraph', children: parseInline(parts.join(' '), first, problems) });
  }
  return blocks;
}

/** Parse Markdown text. `firstLine` is the line number of the first line of `source` in its file. */
export function parseMarkdown(source: string, firstLine = 1): ParsedMarkdown {
  const lines = source
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((text, index) => ({ text, no: firstLine + index }));
  const problems: MarkdownProblem[] = [];
  const blocks = parseBlocks(lines, problems, new Set<string>(), false);
  return { blocks, problems };
}

/** The plain text of inline content, for tables of contents and search. */
export function inlineText(inlines: Inline[]): string {
  return inlines
    .map((inline) => {
      switch (inline.t) {
        case 'text':
        case 'code':
          return inline.text;
        case 'math':
          return inline.latex;
        default:
          return inlineText(inline.children);
      }
    })
    .join('');
}

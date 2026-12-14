export interface FrontMatter {
  data: Record<string, string>;
  /** The Markdown after the front matter. */
  body: string;
  /** Number of lines taken by the front matter, so error line numbers can point into the file. */
  offset: number;
}

/**
 * Reads a `---` block of `key: value` lines at the start of a file. Values are plain text. There is no nesting,
 * because lesson metadata does not need it, and a small grammar cannot surprise an author.
 */
export function parseFrontMatter(source: string): FrontMatter | { error: string } {
  const text = source.replace(/\r\n/g, '\n');
  if (!text.startsWith('---\n'))
    return { error: 'The file must start with a --- front matter block.' };
  const end = text.indexOf('\n---', 4);
  if (end === -1) return { error: 'The front matter is not closed with ---.' };
  const data: Record<string, string> = {};
  const lines = text.slice(4, end).split('\n');
  for (const [index, line] of lines.entries()) {
    if (line.trim() === '') continue;
    const colon = line.indexOf(':');
    if (colon <= 0) return { error: `Front matter line ${index + 2} is not "key: value".` };
    const key = line.slice(0, colon).trim();
    if (!/^[a-z][a-zA-Z0-9]*$/.test(key))
      return { error: `Front matter key "${key}" is not a plain name.` };
    if (key in data) return { error: `Front matter key "${key}" is repeated.` };
    data[key] = line.slice(colon + 1).trim();
  }
  const after = text.slice(end + 4);
  const body = after.startsWith('\n') ? after.slice(1) : after;
  return { data, body, offset: text.slice(0, text.length - body.length).split('\n').length - 1 };
}

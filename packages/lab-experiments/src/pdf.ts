import { drawingOf } from './pdfDiagram.ts';
import type { Drawing } from './pdfDiagram.ts';
import type { Report, ReportLabels } from './report.ts';

/**
 * The report as a PDF file, written here and not by a library: text and tables in the standard fonts of the format, on
 * A4 pages. It carries the same words as the HTML page, and the drawing of the circuit (`pdfDiagram.ts`). It writes the
 * characters that the standard fonts do not have in their nearest plain form (Ω as "ohm").
 */

const PAGE = { width: 595, height: 842, margin: 56 } as const;
type Font = 'F1' | 'F2' | 'F3';

interface Line {
  text: string;
  font: Font;
  size: number;
  /** Space left above the line, in points. */
  before: number;
  /** A drawing in place of text: the line is as high as it. */
  drawing?: Drawing;
}

const REPLACE: Record<string, string> = {
  Ω: 'ohm',
  '−': '-',
  '–': '-',
  '—': '-',
  '‘': "'",
  '’': "'",
  '“': '"',
  '”': '"',
  '≈': '~',
  '≥': '>=',
  '≤': '<=',
  '→': '->',
  '✓': '[x]',
  '☐': '[ ]',
  μ: 'u',
  '…': '...',
};

/** Text the standard fonts can write: Latin-1 as it is, the rest in plain form, and anything else as a question mark. */
export function pdfText(text: string): string {
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    if (REPLACE[ch] !== undefined) out += REPLACE[ch];
    else if (code === 9 || code === 10) out += ' ';
    else if (code >= 32 && code < 127) out += ch;
    else if (code >= 160 && code <= 255) out += ch;
    else out += '?';
  }
  return out;
}

const escape = (text: string): string =>
  text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

/** Words wrapped to a width in characters. A word longer than the line is cut. */
export function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  for (const paragraph of text.split(/\n/)) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter((w) => w !== '')) {
      let rest = word;
      while (rest.length > width) {
        if (line !== '') {
          out.push(line);
          line = '';
        }
        out.push(rest.slice(0, width));
        rest = rest.slice(width);
      }
      if (line === '') line = rest;
      else if (line.length + 1 + rest.length <= width) line += ` ${rest}`;
      else {
        out.push(line);
        line = rest;
      }
    }
    out.push(line);
  }
  return out;
}

/** The lines of the report, with their fonts. */
function layout(report: Report, labels: ReportLabels): Line[] {
  const lines: Line[] = [];
  const add = (text: string, font: Font, size: number, before = 0): void => {
    lines.push({ text: pdfText(text), font, size, before });
  };
  const paragraph = (text: string, size = 10.5, before = 3): void => {
    wrap(pdfText(text), size > 10 ? 92 : 100).forEach((t, i) =>
      add(t, 'F1', size, i === 0 ? before : 0),
    );
  };
  const heading = (text: string): void => add(text, 'F2', 12.5, 14);

  add(`${labels.heading}: ${report.title}`, 'F2', 17, 0);
  add(`${labels.student}: ${report.student}`, 'F1', 10.5, 6);
  add(`${labels.date}: ${report.date}`, 'F1', 10.5, 0);
  heading(labels.objective);
  paragraph(report.objective);

  const drawing =
    report.diagramSvg === undefined
      ? undefined
      : drawingOf(report.diagramSvg, PAGE.width - 2 * PAGE.margin, 230, pdfText);
  if (drawing !== undefined) {
    heading(labels.circuit);
    lines.push({ text: '', font: 'F1', size: drawing.height / 1.35, before: 4, drawing });
  }

  heading(labels.procedure);
  for (const step of report.steps) {
    const wrapped = wrap(pdfText(step.text), 86);
    wrapped.forEach((t, i) =>
      add(i === 0 ? `${step.done ? '[x]' : '[ ]'} ${t}` : `    ${t}`, 'F1', 10.5, i === 0 ? 3 : 0),
    );
  }

  heading(labels.results);
  for (const r of report.results) {
    const state = !r.recorded
      ? labels.notRecorded
      : `${r.measured}  (${labels.expected}: ${r.expected}${r.error === undefined ? '' : `, ${labels.error}: ${r.error.toFixed(1)} %`})${r.within ? '' : `  ${labels.outsideTolerance}`}`;
    wrap(pdfText(`${r.label}: ${state}`), 92).forEach((t, i) =>
      add(i === 0 ? t : `    ${t}`, 'F1', 10.5, i === 0 ? 3 : 0),
    );
  }

  heading(labels.observations);
  for (const table of report.tables) {
    add(table.title, 'F2', 10.5, 8);
    const rows = [
      ['', ...table.columns.map((c) => (c.unit === '' ? c.label : `${c.label} (${c.unit})`))],
      ...table.rows.map((row) => [row.label, ...row.cells.map((cell) => cell.text)]),
    ];
    const widths = rows[0]!.map((_, c) =>
      Math.min(24, Math.max(...rows.map((row) => pdfText(row[c] ?? '').length))),
    );
    rows.forEach((row, r) => {
      const text = row
        .map((cell, c) => pdfText(cell).slice(0, widths[c]).padEnd(widths[c]!))
        .join('  ');
      add(text.trimEnd(), 'F3', 9, r === 0 ? 4 : 0);
    });
  }

  if (report.expectedObservations.length > 0) {
    heading(labels.expectedObservations);
    for (const o of report.expectedObservations) paragraph(`- ${o}`);
  }
  heading(labels.findings);
  if (report.findings.length === 0) paragraph(labels.noFindings);
  for (const f of report.findings) paragraph(`- ${f}`);

  if (report.analysis.length > 0) {
    heading(labels.analysis);
    for (const a of report.analysis) paragraph(a);
  }
  heading(labels.questions);
  for (const q of report.questions) {
    paragraph(q.text, 10.5, 6);
    paragraph(q.answer === '' ? labels.noAnswer : q.answer, 10.5, 1);
  }

  heading(labels.conclusion);
  paragraph(report.conclusion === '' ? labels.noConclusion : report.conclusion);
  return lines;
}

/** The pages: the lines that fit on each. */
function paginate(lines: readonly Line[]): Line[][] {
  const pages: Line[][] = [[]];
  let y = PAGE.height - PAGE.margin;
  for (const line of lines) {
    const height = line.size * 1.35;
    const needed = height + line.before;
    if (y - needed < PAGE.margin && pages[pages.length - 1]!.length > 0) {
      pages.push([]);
      y = PAGE.height - PAGE.margin;
    }
    pages[pages.length - 1]!.push(line);
    y -= needed;
  }
  return pages;
}

function content(page: readonly Line[]): string {
  let y = PAGE.height - PAGE.margin;
  const out: string[] = [];
  for (const line of page) {
    const top = y - line.before;
    y = top - line.size * 1.35;
    if (line.drawing !== undefined) {
      out.push(line.drawing.draw(PAGE.margin, top));
      continue;
    }
    out.push(
      `BT /${line.font} ${line.size} Tf ${PAGE.margin} ${y.toFixed(2)} Td (${escape(line.text)}) Tj ET`,
    );
  }
  return out.join('\n');
}

export function reportPdf(report: Report, labels: ReportLabels): Uint8Array {
  const pages = paginate(layout(report, labels));
  const objects: string[] = [];
  // 1 catalog, 2 pages, 3-5 fonts, then a page and its content for each page.
  const firstPage = 6;
  const kids = pages.map((_, i) => `${firstPage + 2 * i} 0 R`).join(' ');
  objects.push('<< /Type /Catalog /Pages 2 0 R >>');
  objects.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  objects.push(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  );
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>');
  pages.forEach((page, i) => {
    const stream = content(page);
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${firstPage + 2 * i + 1} 0 R >>`,
    );
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });

  let file = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(file.length);
    file += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) file += `${String(offset).padStart(10, '0')} 00000 n \n`;
  file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  // Every character is one byte: the text was reduced to Latin-1 and the rest is ASCII.
  const bytes = new Uint8Array(file.length);
  for (let i = 0; i < file.length; i += 1) bytes[i] = file.charCodeAt(i) & 0xff;
  return bytes;
}

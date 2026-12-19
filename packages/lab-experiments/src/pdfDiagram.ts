/**
 * The circuit of an experiment drawn into a PDF page (`pdf.ts`). The application makes the drawing as SVG markup (the page's
 * `DiagramSvg`) and the report carries it as a string. This reads that markup, which is only what the drawing uses: lines,
 * polylines, polygons, rectangles, circles and text, in groups that may be moved and turned, with stroke and fill that are
 * either the current colour (black here) or none. It turns each into the drawing operators of a PDF page. Anything else in
 * the markup is left out, not guessed at.
 */

type Matrix = readonly [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** `a` applied after `b`: a point is moved by `b` first. */
const multiply = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];

/** A `transform` attribute of translations, rotations (in degrees) and scales, in the order they are written. */
export function parseTransform(text: string | undefined): Matrix {
  let m = IDENTITY;
  if (text === undefined) return m;
  for (const part of text.matchAll(/(translate|rotate|scale)\(([^)]*)\)/g)) {
    const n = part[2]!
      .split(/[\s,]+/)
      .filter((x) => x !== '')
      .map(Number);
    if (n.some((x) => !Number.isFinite(x))) continue;
    if (part[1] === 'translate') m = multiply(m, [1, 0, 0, 1, n[0] ?? 0, n[1] ?? 0]);
    else if (part[1] === 'scale') m = multiply(m, [n[0] ?? 1, 0, 0, n[1] ?? n[0] ?? 1, 0, 0]);
    else {
      const t = ((n[0] ?? 0) * Math.PI) / 180;
      m = multiply(m, [Math.cos(t), Math.sin(t), -Math.sin(t), Math.cos(t), 0, 0]);
    }
  }
  return m;
}

interface Style {
  stroke: boolean;
  fill: boolean;
  width: number;
  size: number;
  anchor: 'start' | 'middle' | 'end';
}

const attributes = (text: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const m of text.matchAll(/([a-zA-Z][a-zA-Z0-9:-]*)="([^"]*)"/g)) out[m[1]!] = m[2]!;
  return out;
};

const decode = (text: string): string =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&');

const numbers = (text: string | undefined): number[] =>
  (text ?? '')
    .split(/[\s,]+/)
    .filter((x) => x !== '')
    .map(Number)
    .filter((x) => Number.isFinite(x));

const painted = (value: string | undefined, fallback: boolean): boolean =>
  value === undefined ? fallback : value !== 'none';

/** The size of the drawing in its own units, from the `viewBox`. */
export function viewBoxOf(svg: string): { x: number; y: number; w: number; h: number } | undefined {
  const m = /<svg\b[^>]*\bviewBox="([^"]*)"/.exec(svg);
  const n = numbers(m?.[1]);
  if (n.length !== 4 || n[2]! <= 0 || n[3]! <= 0) return undefined;
  return { x: n[0]!, y: n[1]!, w: n[2]!, h: n[3]! };
}

export interface Drawing {
  /** The height the drawing takes on the page, in points. */
  height: number;
  /** The operators, for a drawing whose top left is at (`left`, `top`) on the page. */
  draw: (left: number, top: number) => string;
}

/** A drawing of the markup in a box of this width, no higher than `maxHeight` points. Undefined when there is none to draw. */
export function drawingOf(
  svg: string,
  width: number,
  maxHeight: number,
  escapeText: (s: string) => string,
): Drawing | undefined {
  const box = viewBoxOf(svg);
  if (box === undefined) return undefined;
  const scale = Math.min(width / box.w, maxHeight / box.h);
  const height = box.h * scale;

  const draw = (left: number, top: number): string => {
    // A point of the drawing on the page: moved by the groups it is in, then into the box, with y going up.
    const out: string[] = [];
    const place = (m: Matrix, x: number, y: number): [number, number] => {
      const px = m[0] * x + m[2] * y + m[4];
      const py = m[1] * x + m[3] * y + m[5];
      return [left + (px - box.x) * scale, top - (py - box.y) * scale];
    };
    const f = (v: number): string => v.toFixed(2);
    const stack: { m: Matrix; style: Style }[] = [
      { m: IDENTITY, style: { stroke: false, fill: false, width: 1, size: 10, anchor: 'start' } },
    ];
    out.push('q', '0 g', '0 G', '1 J', '1 j');
    const tag = /<(\/?)([a-zA-Z]+)([^>]*?)(\/?)>|([^<]+)/g;
    let text: { m: Matrix; style: Style; at: [number, number] } | undefined;
    for (const t of svg.matchAll(tag)) {
      if (t[5] !== undefined) {
        if (text !== undefined) {
          const content = escapeText(decode(t[5]).trim());
          const approx = content.length * text.style.size * scale * 0.5;
          const dx =
            text.style.anchor === 'middle' ? approx / 2 : text.style.anchor === 'end' ? approx : 0;
          out.push(
            `BT /F1 ${f(text.style.size * scale)} Tf ${f(text.at[0] - dx)} ${f(text.at[1])} Td (${content
              .replace(/\\/g, '\\\\')
              .replace(/\(/g, '\\(')
              .replace(/\)/g, '\\)')}) Tj ET`,
          );
        }
        continue;
      }
      const closing = t[1] === '/';
      const name = t[2]!;
      const selfClosing = t[4] === '/';
      const top = stack[stack.length - 1]!;
      if (closing) {
        if (name === 'g' || name === 'svg') stack.pop();
        if (name === 'text') text = undefined;
        continue;
      }
      const a = attributes(t[3] ?? '');
      const m = multiply(top.m, parseTransform(a['transform']));
      const style: Style = {
        stroke: painted(a['stroke'], top.style.stroke),
        fill: painted(a['fill'], top.style.fill),
        width: a['stroke-width'] === undefined ? top.style.width : Number(a['stroke-width']),
        size: a['font-size'] === undefined ? top.style.size : Number(a['font-size']),
        anchor: (a['text-anchor'] as Style['anchor'] | undefined) ?? top.style.anchor,
      };
      const paint = (): string =>
        style.fill && style.stroke ? 'B' : style.fill ? 'f' : style.stroke ? 'S' : 'n';
      const width = `${f(style.width * scale)} w`;
      switch (name) {
        case 'svg':
        case 'g':
          if (!selfClosing) stack.push({ m, style });
          break;
        case 'line': {
          const [x1, y1] = place(m, Number(a['x1'] ?? 0), Number(a['y1'] ?? 0));
          const [x2, y2] = place(m, Number(a['x2'] ?? 0), Number(a['y2'] ?? 0));
          if (style.stroke) out.push(width, `${f(x1)} ${f(y1)} m ${f(x2)} ${f(y2)} l S`);
          break;
        }
        case 'polyline':
        case 'polygon': {
          const n = numbers(a['points']);
          if (n.length < 4) break;
          const pts: string[] = [];
          for (let i = 0; i + 1 < n.length; i += 2) {
            const [x, y] = place(m, n[i]!, n[i + 1]!);
            pts.push(`${f(x)} ${f(y)} ${i === 0 ? 'm' : 'l'}`);
          }
          // A polyline is not filled; a polygon is closed.
          const closed = name === 'polygon';
          const op = closed ? paint() : style.stroke ? 'S' : 'n';
          out.push(width, `${pts.join(' ')} ${closed && op !== 'n' ? 'h ' : ''}${op}`);
          break;
        }
        case 'rect': {
          const x = Number(a['x'] ?? 0);
          const y = Number(a['y'] ?? 0);
          const w = Number(a['width'] ?? 0);
          const h = Number(a['height'] ?? 0);
          const corners = [
            [x, y],
            [x + w, y],
            [x + w, y + h],
            [x, y + h],
          ].map(([px, py]) => place(m, px!, py!));
          const op = paint();
          out.push(
            width,
            `${corners.map(([px, py], i) => `${f(px!)} ${f(py!)} ${i === 0 ? 'm' : 'l'}`).join(' ')} h ${op}`,
          );
          break;
        }
        case 'circle': {
          const cx = Number(a['cx'] ?? 0);
          const cy = Number(a['cy'] ?? 0);
          const r = Number(a['r'] ?? 0);
          const k = 0.5523 * r;
          const p = (x: number, y: number): string => {
            const [px, py] = place(m, x, y);
            return `${f(px)} ${f(py)}`;
          };
          out.push(
            width,
            `${p(cx + r, cy)} m ${p(cx + r, cy + k)} ${p(cx + k, cy + r)} ${p(cx, cy + r)} c ` +
              `${p(cx - k, cy + r)} ${p(cx - r, cy + k)} ${p(cx - r, cy)} c ` +
              `${p(cx - r, cy - k)} ${p(cx - k, cy - r)} ${p(cx, cy - r)} c ` +
              `${p(cx + k, cy - r)} ${p(cx + r, cy - k)} ${p(cx + r, cy)} c h ${paint()}`,
          );
          break;
        }
        case 'text':
          if (!selfClosing)
            text = { m, style, at: place(m, Number(a['x'] ?? 0), Number(a['y'] ?? 0)) };
          break;
        default:
          break;
      }
    }
    out.push('Q');
    return out.join('\n');
  };
  return { height, draw };
}

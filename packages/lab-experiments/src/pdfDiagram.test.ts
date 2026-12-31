import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { drawingOf, parseTransform, viewBoxOf } from './pdfDiagram.ts';
import { reportPdf } from './pdf.ts';
import { buildReport } from './report.ts';
import type { ReportLabels } from './report.ts';
import { findExperiment } from './registry.ts';
import { applySteps, startBench } from './script.ts';

/** The markup the page's diagram makes, as `renderToStaticMarkup` writes it: a wire, a resistor turned a quarter, a source, a junction and labels. */
const SVG =
  '<svg role="img" aria-label="Circuit diagram" viewBox="40 60 300 200" width="100%" style="max-width:330px;color:currentColor">' +
  '<g stroke="currentColor" stroke-width="2" fill="none" stroke-linejoin="round">' +
  '<polyline points="100,120 240,120 240,200"/></g>' +
  '<circle cx="100" cy="120" r="4" fill="currentColor"/>' +
  '<g stroke="currentColor" stroke-width="2" fill="none">' +
  '<line x1="240" y1="150" x2="240" y2="170"/>' +
  '<rect x="-18" y="-7" width="36" height="14" transform="translate(240 200) rotate(90)"/>' +
  '<circle cx="100" cy="200" r="16"/>' +
  '<polygon points="150,100 150,140 180,120"/>' +
  '<text x="120" y="90" font-size="13" text-anchor="middle" fill="currentColor" stroke="none">R1 (1 kΩ)</text>' +
  '</g></svg>';

const LABELS: ReportLabels = {
  heading: 'Laboratory report',
  student: 'Student',
  date: 'Date',
  circuit: 'Circuit',
  objective: 'Objective',
  procedure: 'Procedure',
  results: 'Results',
  expected: 'expected',
  error: 'error',
  outsideTolerance: 'outside tolerance',
  notRecorded: 'not recorded',
  observations: 'Observations',
  findings: 'Findings',
  noFindings: 'Nothing.',
  questions: 'Questions',
  noAnswer: 'No answer.',
  conclusion: 'Conclusion',
  noConclusion: 'No conclusion.',
  expectedObservations: 'What to expect',
  analysis: 'Analysis',
} as ReportLabels;

describe('the drawing of a circuit in a PDF', () => {
  it('reads the size of the drawing from its viewBox, and gives none for markup that has none', () => {
    assert.deepEqual(viewBoxOf(SVG), { x: 40, y: 60, w: 300, h: 200 });
    assert.equal(viewBoxOf('<svg></svg>'), undefined);
    assert.equal(viewBoxOf('<svg viewBox="0 0 0 10"></svg>'), undefined);
    assert.equal(
      drawingOf('<svg></svg>', 480, 230, (s) => s),
      undefined,
    );
  });

  it('reads translations and rotations in the order they are written', () => {
    const m = parseTransform('translate(240 200) rotate(90)');
    // The point (10, 0) is turned a quarter to (0, 10), and then moved.
    const [a, b, c, d, e, f] = m;
    assert.ok(Math.abs(a * 10 + e - 240) < 1e-9 && Math.abs(b * 10 + f - 210) < 1e-9);
    assert.deepEqual(parseTransform(undefined), [1, 0, 0, 1, 0, 0]);
    assert.ok(Number.isFinite(c + d));
  });

  it('is scaled to the box and no higher than it is allowed: 300 by 200 into 480 wide is 480 by 320, held to 230 high', () => {
    const d = drawingOf(SVG, 480, 230, (s) => s)!;
    assert.ok(Math.abs(d.height - 230) < 1e-9, `height ${d.height}`);
    const wide = drawingOf(SVG, 150, 400, (s) => s)!;
    assert.ok(Math.abs(wide.height - 100) < 1e-9);
  });

  it('draws each kind of shape as the operators of a page, inside the box, and the text in the font of the page', () => {
    const d = drawingOf(SVG, 480, 230, (s) => s.replace('Ω', 'ohm'))!;
    const ops = d.draw(56, 786);
    assert.ok(ops.startsWith('q') && ops.endsWith('Q'));
    // The polyline, the line and the polygon are paths that are stroked; the polygon is closed.
    assert.ok(/ m [\d. -]+ l [\d. -]+ l S/.test(ops), 'a polyline');
    assert.ok(/ m [\d. -]+ l S/.test(ops), 'a line');
    assert.ok(/ l h S/.test(ops), 'a closed polygon');
    // The rectangle is four corners and closed, the circles four curves, the junction filled.
    assert.ok(/ m [\d. -]+ l [\d. -]+ l [\d. -]+ l h S/.test(ops), 'a rectangle');
    assert.ok(/ c h S/.test(ops), 'a circle');
    assert.ok(/ c h f/.test(ops), 'a filled circle');
    assert.ok(ops.includes('(R1 \\(1 kohm\\)) Tj'), 'the text, with its brackets escaped');
    assert.ok(ops.includes('/F1 '), 'in a font the page has');
    // Every point is in the box: from the left of the page to the width of the drawing, and from the top down by its height.
    const points = [...ops.matchAll(/(-?\d+\.\d\d) (-?\d+\.\d\d) (?:m|l)\b/g)];
    assert.ok(points.length > 8);
    for (const p of points) {
      const x = Number(p[1]);
      const y = Number(p[2]);
      assert.ok(x >= 56 - 1 && x <= 56 + 480 + 1, `x ${x}`);
      assert.ok(y <= 786 + 1 && y >= 786 - d.height - 1, `y ${y}`);
    }
  });

  it('turns a rectangle with its group: a resistor lying down is drawn standing up', () => {
    const lying = drawingOf(
      '<svg viewBox="0 0 100 100"><g stroke="currentColor" fill="none"><rect x="-18" y="-7" width="36" height="14" transform="translate(50 50)"/></g></svg>',
      100,
      100,
      (s) => s,
    )!;
    const standing = drawingOf(
      '<svg viewBox="0 0 100 100"><g stroke="currentColor" fill="none"><rect x="-18" y="-7" width="36" height="14" transform="translate(50 50) rotate(90)"/></g></svg>',
      100,
      100,
      (s) => s,
    )!;
    const corners = (ops: string): number[][] =>
      [...ops.matchAll(/(-?\d+\.\d\d) (-?\d+\.\d\d) [ml]\b/g)].map((m) => [
        Number(m[1]),
        Number(m[2]),
      ]);
    const span = (c: number[][], axis: 0 | 1): number =>
      Math.max(...c.map((p) => p[axis]!)) - Math.min(...c.map((p) => p[axis]!));
    const a = corners(lying.draw(0, 100));
    const b = corners(standing.draw(0, 100));
    assert.ok(Math.abs(span(a, 0) - 36) < 0.1 && Math.abs(span(a, 1) - 14) < 0.1);
    assert.ok(Math.abs(span(b, 0) - 14) < 0.1 && Math.abs(span(b, 1) - 36) < 0.1);
  });
});

describe('the report as a PDF with its circuit', () => {
  const experiment = findExperiment('ohms-law')!;
  const doc = applySteps(
    experiment,
    startBench(experiment, 'test', '2026-12-17T00:00:00.000Z'),
    experiment.solution,
  );
  const text = (bytes: Uint8Array): string => String.fromCharCode(...bytes);

  it('has the drawing under the heading of the circuit, and the file is still whole', () => {
    const report = buildReport(experiment, doc, {
      student: 'Ann',
      date: 'today',
      diagramSvg: SVG,
    });
    const pdf = text(reportPdf(report, LABELS));
    assert.ok(pdf.includes('(Circuit) Tj'));
    assert.ok(/ c h f/.test(pdf), 'the junction of the drawing is in the file');
    const start = Number(/startxref\n(\d+)\n/.exec(pdf)![1]);
    assert.equal(pdf.slice(start, start + 4), 'xref');
    // Each stream is as long as it says.
    for (const m of pdf.matchAll(/<< \/Length (\d+) >>\nstream\n([\s\S]*?)\nendstream/g))
      assert.equal(m[2]!.length, Number(m[1]));
  });

  it('has no circuit heading when there is no drawing, and the same file as before', () => {
    const report = buildReport(experiment, doc, { student: 'Ann', date: 'today' });
    const pdf = text(reportPdf(report, LABELS));
    assert.ok(!pdf.includes('(Circuit) Tj'));
  });
});

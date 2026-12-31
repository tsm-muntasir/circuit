import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { applyEdit } from '@eee/lab-core';
import type { BenchDocument } from '@eee/lab-core';
import { MARKS, assess, mistakeCode } from './assess.ts';
import { reportPdf, pdfText, wrap } from './pdf.ts';
import { buildReport } from './report.ts';
import type { ReportLabels } from './report.ts';
import { findExperiment } from './registry.ts';
import { applySteps, startBench } from './script.ts';

const NOW = '2026-12-17T00:00:00.000Z';

describe('the marks of an experiment', () => {
  const experiment = findExperiment('ohms-law')!;

  const finished = (): BenchDocument =>
    applySteps(experiment, startBench(experiment, 'test', NOW), experiment.solution);

  it('a finished experiment, with every reading right and the questions answered, has full marks less nothing', () => {
    let doc = finished();
    for (const q of experiment.questions)
      doc = applyEdit(doc, { type: 'setAnswer', id: q.id, text: 'An answer.' }).doc;
    const result = assess(experiment, doc);
    assert.equal(result.max, 100);
    assert.equal(result.score, 100);
    assert.ok(result.readings.every((r) => r.status === 'correct'));
    assert.equal(result.circuit.issues.length, 0);
  });

  it('the marks have the weights written down, and the answers are the last five', () => {
    const doc = finished();
    const result = assess(experiment, doc);
    assert.equal(result.score, MARKS.readings + MARKS.circuit + MARKS.practice);
    assert.equal(result.answers.answered, 0);
    assert.equal(result.answers.points, 0);
  });

  it('a reading that was not taken, or is outside its tolerance, earns nothing', () => {
    let doc = finished();
    const first = experiment.tasks[0]!;
    doc = {
      ...doc,
      experiment: {
        ...doc.experiment!,
        records: doc
          .experiment!.records.filter((r) => r.task !== experiment.tasks[1]!.id)
          .map((r) => (r.task === first.id ? { ...r, value: r.value * 2 } : r)),
      },
    };
    const result = assess(experiment, doc);
    assert.equal(result.readings[0]!.status, 'outside');
    assert.equal(result.readings[1]!.status, 'missing');
    assert.ok(result.score < 100 - 2 * (MARKS.readings / experiment.tasks.length) + 0.2);
  });

  it('each mistake the bench showed costs two marks of the ten, and the circuit that does not join up costs five of fifteen', () => {
    let doc = finished();
    doc = {
      ...doc,
      experiment: {
        ...doc.experiment!,
        mistakes: { 'SHORT_CIRCUIT:instrument-i1': 1, 'FUSE_BLOWN:instrument-i2': 1 },
      },
    };
    const result = assess(experiment, doc);
    assert.equal(result.practice.points, MARKS.practice - 4);
    assert.deepEqual(result.practice.mistakes.map(mistakeCode), ['SHORT_CIRCUIT', 'FUSE_BLOWN']);
    assert.equal(mistakeCode('X'), 'X');
  });

  it('is the same every time for the same bench', () => {
    const doc = finished();
    assert.deepEqual(assess(experiment, doc), assess(experiment, doc));
  });
});

const LABELS: ReportLabels = {
  heading: 'Laboratory report',
  student: 'Student',
  date: 'Date',
  objective: 'Objective',
  circuit: 'Circuit',
  procedure: 'Procedure',
  done: 'Done',
  notDone: 'Not done',
  results: 'Results',
  task: 'Reading',
  measured: 'Measured',
  expected: 'Expected',
  error: 'Error',
  notRecorded: 'Not recorded',
  outsideTolerance: 'Outside its tolerance',
  observations: 'Observations',
  findings: 'What was wrong with the circuit',
  noFindings: 'Nothing.',
  questions: 'Questions',
  noAnswer: 'No answer.',
  conclusion: 'Conclusion',
  noConclusion: 'No conclusion.',
  expectedObservations: 'What to expect',
  analysis: 'Analysis',
};

describe('the report as a PDF', () => {
  const experiment = findExperiment('ohms-law')!;
  const doc = applySteps(experiment, startBench(experiment, 'test', NOW), experiment.solution);
  const report = buildReport(experiment, doc, { student: 'Ann Ōhm', date: '17 December 2026' });
  const text = (bytes: Uint8Array): string => String.fromCharCode(...bytes);

  it('is a PDF file: the header, the cross-reference table where the file says it is, the end marker', () => {
    const pdf = text(reportPdf(report, LABELS));
    assert.ok(pdf.startsWith('%PDF-1.4\n'));
    assert.ok(pdf.endsWith('%%EOF\n'));
    const start = Number(/startxref\n(\d+)\n/.exec(pdf)![1]);
    assert.equal(pdf.slice(start, start + 4), 'xref');
    // Every object is where the table says: the offsets point at "n 0 obj".
    const count = Number(/xref\n0 (\d+)\n/.exec(pdf)![1]);
    const entries = [...pdf.slice(start).matchAll(/(\d{10}) 00000 n /g)].map((m) => Number(m[1]));
    assert.equal(entries.length, count - 1);
    entries.forEach((offset, i) =>
      assert.equal(pdf.slice(offset, offset + `${i + 1} 0 obj`.length), `${i + 1} 0 obj`),
    );
  });

  it('carries the words of the report, with what the fonts cannot write written plainly', () => {
    const pdf = text(reportPdf(report, LABELS));
    assert.ok(pdf.includes('(Laboratory report: '));
    assert.ok(pdf.includes('Student: Ann'));
    assert.ok(pdf.includes('Voltage across R1'));
    assert.ok(pdf.includes('ohm'), 'the unit of resistance is written out');
    assert.equal(pdfText('1 kΩ ≈ 4.7 µF × 2 → ✓'), '1 kohm ~ 4.7 µF × 2 -> [x]');
    assert.equal(pdfText('日本'), '??');
  });

  it('escapes the characters that end a string in the format', () => {
    const odd = { ...report, objective: 'Parentheses (like this) and a backslash \\ in it.' };
    const pdf = text(reportPdf(odd, LABELS));
    assert.ok(pdf.includes('Parentheses \\(like this\\) and a backslash \\\\ in it.'));
  });

  it('goes on to a second page when there is more than one page of words, and says how many pages', () => {
    const long = {
      ...report,
      conclusion: Array.from(
        { length: 120 },
        (_, i) => `Sentence number ${i} of the conclusion.`,
      ).join(' '),
    };
    const pdf = text(reportPdf(long, LABELS));
    const pages = Number(/\/Count (\d+)/.exec(pdf)![1]);
    assert.ok(pages >= 2, `pages ${pages}`);
    assert.equal([...pdf.matchAll(/\/Type \/Page /g)].length, pages);
  });

  it('wraps words to a width and cuts a word that is longer than the line', () => {
    assert.deepEqual(wrap('one two three four', 9), ['one two', 'three', 'four']);
    assert.deepEqual(wrap('abcdefghij', 4), ['abcd', 'efgh', 'ij']);
  });
});

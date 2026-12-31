import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { applyEdit } from '@eee/lab-core';
import { buildReport, escapeHtml, renderReportHtml } from './report.ts';
import type { ReportLabels } from './report.ts';
import { applySteps, startBench } from './script.ts';
import { EXPERIMENTS } from './registry.ts';

const NOW = '2026-12-16T00:00:00.000Z';
const LABELS: ReportLabels = {
  heading: 'Laboratory report',
  student: 'Student',
  date: 'Date',
  objective: 'Objective',
  circuit: 'Circuit',
  procedure: 'Procedure',
  done: 'done',
  notDone: 'not done',
  results: 'Results',
  task: 'Measurement',
  measured: 'Measured',
  expected: 'Expected',
  error: 'Error',
  notRecorded: 'not recorded',
  outsideTolerance: 'outside tolerance',
  observations: 'Observations',
  findings: 'Findings',
  noFindings: 'Nothing was wrong.',
  questions: 'Questions',
  noAnswer: 'No answer.',
  conclusion: 'Conclusion',
  noConclusion: 'No conclusion.',
  expectedObservations: 'What to expect',
  analysis: 'Analysis',
};

describe('the report', () => {
  const experiment = EXPERIMENTS.find((e) => e.slug === 'divider-loading')!;
  const done = applySteps(experiment, startBench(experiment, 't', NOW), experiment.solution);

  it('holds the readings as they were on the displays, against what was expected, with the error', () => {
    const report = buildReport(experiment, done, { student: 'Ann', date: '2026-12-16' });
    assert.equal(report.results.length, 2);
    const high = report.results.find((r) => r.label.includes('R4'))!;
    assert.equal(high.measured, '4.76 V');
    assert.equal(high.recorded, true);
    assert.ok(high.error !== undefined && high.error < -4 && high.error > -5.5);
    assert.equal(
      report.steps.every((s) => s.done),
      true,
    );
    assert.equal(report.tables[0]!.rows.length, 2);
  });

  it('says what has not been done: no readings, steps not done, no answers', () => {
    const empty = buildReport(experiment, startBench(experiment, 't', NOW), {
      student: 'Ann',
      date: 'x',
    });
    assert.ok(empty.results.every((r) => !r.recorded && r.measured === ''));
    assert.ok(empty.steps.some((s) => !s.done));
    const html = renderReportHtml(empty, LABELS);
    assert.match(html, /not recorded/);
    assert.match(html, /No conclusion\./);
    assert.match(html, /No answer\./);
  });

  it('is an HTML page with the student, the tables, the answers and the conclusion, and a print style', () => {
    let doc = done;
    doc = applyEdit(doc, { type: 'setAnswer', id: 'q1', text: 'The 1 MΩ one.\n\nBy 5 %.' }).doc;
    doc = applyEdit(doc, { type: 'setConclusion', text: 'The meter loads the divider.' }).doc;
    const report = buildReport(experiment, doc, {
      student: 'Ann',
      date: '2026-12-16',
      findings: ['R4 is in a short.'],
    });
    const html = renderReportHtml(report, LABELS, 'en');
    assert.match(html, /^<!doctype html>/);
    assert.match(html, /<html lang="en">/);
    assert.match(html, /Student: Ann/);
    assert.match(html, /<td class="num">4\.76 V<\/td>/);
    assert.match(html, /<p>The 1 MΩ one\.<\/p><p>By 5 %\.<\/p>/);
    assert.match(html, /The meter loads the divider\./);
    assert.match(html, /<li>R4 is in a short\.<\/li>/);
    assert.match(html, /@media print/);
    assert.doesNotMatch(html, /Nothing was wrong/);
  });

  it('writes nothing it was given as markup: names, answers and findings are text', () => {
    const doc = applyEdit(done, {
      type: 'setConclusion',
      text: '<script>alert(1)</script><img src=x onerror=alert(2)>',
    }).doc;
    const html = renderReportHtml(
      buildReport(experiment, doc, {
        student: '"><script>alert(3)</script>',
        date: "'; drop table",
        findings: ['<b>bold</b>'],
      }),
      LABELS,
    );
    assert.doesNotMatch(html, /<script>/);
    assert.doesNotMatch(html, /<img /);
    assert.doesNotMatch(html, /<b>bold/);
    assert.match(html, /&lt;script&gt;alert\(3\)&lt;\/script&gt;/);
    assert.equal(escapeHtml(`<>&"'`), '&lt;&gt;&amp;&quot;&#39;');
  });

  it('puts in the diagram that the application drew, as it was given', () => {
    const html = renderReportHtml(
      buildReport(experiment, done, {
        student: 'Ann',
        date: 'x',
        diagramSvg: '<svg id="d"></svg>',
      }),
      LABELS,
    );
    assert.match(html, /<h2>Circuit<\/h2><svg id="d"><\/svg>/);
  });
});

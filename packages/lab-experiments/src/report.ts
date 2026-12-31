import { formatValue } from '@eee/circuit-engine';
import type { BenchDocument } from '@eee/lab-core';
import { evaluateProgress } from './progress.ts';
import { contextOf } from './checks.ts';
import { buildTable } from './table.ts';
import type { BuiltTable } from './table.ts';
import type { Experiment } from './types.ts';

/**
 * The report of an experiment, made from the bench and nothing else (docs/virtual-lab/05 section 7): the observation
 * tables with the readings as they were on the displays, measured against expected with the error, the steps done, the
 * answers and the conclusion. It is an HTML page with a print style, so it can be printed or saved as it is.
 */

export interface ReportResult {
  label: string;
  measured: string;
  expected: string;
  /** Percent, or undefined when nothing is expected but zero. */
  error: number | undefined;
  recorded: boolean;
  within: boolean;
}

export interface Report {
  slug: string;
  title: string;
  objective: string;
  student: string;
  date: string;
  /** The circuit as drawn, as SVG that the application made. */
  diagramSvg: string | undefined;
  steps: { text: string; done: boolean }[];
  results: ReportResult[];
  tables: BuiltTable[];
  /** What was wrong with the circuit, in words. */
  findings: string[];
  /** What a correct circuit shows, and the analysis of the readings, as the experiment gives them: empty for those that have none. */
  expectedObservations: string[];
  analysis: string[];
  questions: { text: string; answer: string }[];
  conclusion: string;
}

export function buildReport(
  experiment: Experiment,
  doc: BenchDocument,
  details: { student: string; date: string; diagramSvg?: string; findings?: readonly string[] },
): Report {
  const ctx = contextOf(doc);
  const progress = evaluateProgress(experiment, ctx);
  return {
    slug: experiment.slug,
    title: experiment.title,
    objective: experiment.objective,
    student: details.student,
    date: details.date,
    diagramSvg: details.diagramSvg,
    steps: progress.steps.map((s) => ({ text: s.step.text, done: s.done })),
    results: progress.tasks.map((t) => ({
      label: t.task.label,
      measured: t.record?.text ?? '',
      expected: formatValue(t.expected, t.task.unit, { digits: 4 }),
      error:
        t.outcome === undefined || !Number.isFinite(t.outcome.error)
          ? undefined
          : t.outcome.error * 100,
      recorded: t.record !== undefined,
      within: t.outcome?.within === true,
    })),
    tables: experiment.tables.map((spec) => buildTable(experiment, spec, doc)),
    findings: [...(details.findings ?? [])],
    expectedObservations: [...(experiment.expectedObservations ?? [])],
    analysis: (experiment.analysis ?? []).flatMap((b) => (b.kind === 'p' ? [b.text] : [])),
    questions: experiment.questions.map((q) => ({
      text: q.text,
      answer: doc.experiment?.answers[q.id] ?? '',
    })),
    conclusion: doc.experiment?.conclusion ?? '',
  };
}

/** The words of the report, from the message catalogue of the application. */
export interface ReportLabels {
  heading: string;
  student: string;
  date: string;
  objective: string;
  circuit: string;
  procedure: string;
  done: string;
  notDone: string;
  results: string;
  task: string;
  measured: string;
  expected: string;
  error: string;
  notRecorded: string;
  outsideTolerance: string;
  observations: string;
  findings: string;
  noFindings: string;
  expectedObservations: string;
  analysis: string;
  questions: string;
  noAnswer: string;
  conclusion: string;
  noConclusion: string;
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const paragraphs = (text: string): string =>
  text
    .split(/\n{2,}/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('');

const STYLE = `
body{font-family:system-ui,Segoe UI,Arial,sans-serif;max-width:46rem;margin:2rem auto;padding:0 1rem;color:#111;line-height:1.45}
h1{font-size:1.6rem;margin:0 0 .25rem}h2{font-size:1.1rem;margin:1.6rem 0 .5rem;border-bottom:1px solid #999;padding-bottom:.15rem}
table{border-collapse:collapse;width:100%;margin:.4rem 0 1rem;font-size:.92rem}th,td{border:1px solid #888;padding:.25rem .5rem;text-align:left}
th{background:#eee}td.num{text-align:right;font-variant-numeric:tabular-nums}td.off{background:#fde8e6}
.meta{color:#444;margin:0 0 1rem}svg{max-width:100%;height:auto}li.done::marker{content:"\\2713  "}li.todo::marker{content:"\\2610  "}
@media print{body{margin:0;max-width:none}h2{break-after:avoid}table,svg{break-inside:avoid}}`;

export function renderReportHtml(report: Report, labels: ReportLabels, lang = 'en'): string {
  const e = escapeHtml;
  const table = (t: BuiltTable): string =>
    `<h3>${e(t.title)}</h3><table><thead><tr><th></th>${t.columns
      .map((c) => `<th>${e(c.label)}${c.unit === '' ? '' : ` (${e(c.unit)})`}</th>`)
      .join('')}</tr></thead><tbody>${t.rows
      .map(
        (r) =>
          `<tr><th scope="row">${e(r.label)}</th>${r.cells
            .map(
              (c) =>
                `<td class="${c.value !== undefined ? 'num' : ''}${c.state === 'off' ? ' off' : ''}">${e(c.text)}</td>`,
            )
            .join('')}</tr>`,
      )
      .join('')}</tbody></table>`;
  return `<!doctype html>
<html lang="${e(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${e(report.title)}</title><style>${STYLE}</style></head><body>
<h1>${e(labels.heading)}: ${e(report.title)}</h1>
<p class="meta">${e(labels.student)}: ${e(report.student)} · ${e(labels.date)}: ${e(report.date)}</p>
<h2>${e(labels.objective)}</h2>${paragraphs(report.objective)}
${report.diagramSvg === undefined ? '' : `<h2>${e(labels.circuit)}</h2>${report.diagramSvg}`}
<h2>${e(labels.procedure)}</h2><ol>${report.steps
    .map(
      (s) =>
        `<li class="${s.done ? 'done' : 'todo'}">${e(s.text)} <small>(${e(s.done ? labels.done : labels.notDone)})</small></li>`,
    )
    .join('')}</ol>
<h2>${e(labels.results)}</h2><table><thead><tr><th>${e(labels.task)}</th><th>${e(labels.measured)}</th><th>${e(labels.expected)}</th><th>${e(labels.error)}</th></tr></thead><tbody>${report.results
    .map(
      (r) =>
        `<tr><td>${e(r.label)}</td><td class="num${r.recorded && !r.within ? ' off' : ''}">${e(r.recorded ? r.measured : labels.notRecorded)}</td><td class="num">${e(r.expected)}</td><td class="num${r.recorded && !r.within ? ' off' : ''}">${
          r.error === undefined
            ? ''
            : e(`${r.error.toFixed(2)} %`) + (r.within ? '' : ` ${e(labels.outsideTolerance)}`)
        }</td></tr>`,
    )
    .join('')}</tbody></table>
<h2>${e(labels.observations)}</h2>${report.tables.map(table).join('')}
${report.expectedObservations.length === 0 ? '' : `<h2>${e(labels.expectedObservations)}</h2><ul>${report.expectedObservations.map((o) => `<li>${e(o)}</li>`).join('')}</ul>`}
<h2>${e(labels.findings)}</h2>${
    report.findings.length === 0
      ? `<p>${e(labels.noFindings)}</p>`
      : `<ul>${report.findings.map((f) => `<li>${e(f)}</li>`).join('')}</ul>`
  }
${report.analysis.length === 0 ? '' : `<h2>${e(labels.analysis)}</h2>${report.analysis.map(paragraphs).join('')}`}
<h2>${e(labels.questions)}</h2>${report.questions
    .map(
      (q) =>
        `<p><strong>${e(q.text)}</strong></p>${q.answer === '' ? `<p><em>${e(labels.noAnswer)}</em></p>` : paragraphs(q.answer)}`,
    )
    .join('')}
<h2>${e(labels.conclusion)}</h2>${report.conclusion === '' ? `<p><em>${e(labels.noConclusion)}</em></p>` : paragraphs(report.conclusion)}
</body></html>
`;
}

import { structuralFindings, resolveNets } from '@eee/lab-core';
import { buildReport, renderReportHtml, reportPdf } from '@eee/lab-experiments';
import type { ReportLabels } from '@eee/lab-experiments';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useT, useTranslator } from '../../../i18n';
import { useAuthStore } from '../../../stores/authStore';
import { FINDING_KEY, FIX_KEY, describeFinding } from '../panels/ConnectionsPanel';
import { useBenchStore } from '../state/benchStore';
import { useExperimentStore } from '../state/experimentStore';
import { DiagramSvg } from './DiagramSvg';
import { comparisonText } from './ExperimentPanel';

function TextArea({
  label,
  value,
  rows,
  onCommit,
}: {
  label: string;
  value: string;
  rows: number;
  onCommit: (text: string) => void;
}) {
  const id = useId();
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <div className="mb-2">
      <label className="form-label small" htmlFor={id}>
        {label}
      </label>
      <textarea
        id={id}
        className="form-control form-control-sm"
        rows={rows}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => text !== value && onCommit(text)}
      />
    </div>
  );
}

/**
 * The report of the experiment: the questions and the conclusion to write, and the page that is made from the bench, as
 * a preview, to print, and to save as a file. Nothing in it is typed twice: the readings are the ones in the table.
 */
export function ReportPanel() {
  const t = useT();
  const translator = useTranslator();
  const experiment = useExperimentStore((s) => s.experiment);
  const progress = useExperimentStore((s) => s.progress);
  const doc = useBenchStore((s) => s.history.present);
  const solution = useBenchStore((s) => s.solution);
  const edit = useBenchStore((s) => s.edit);
  const user = useAuthStore((s) => s.user);
  const [student, setStudent] = useState(user?.displayName ?? '');
  const [date] = useState(() => new Date().toISOString().slice(0, 10));
  const frame = useRef<HTMLIFrameElement>(null);
  const studentId = useId();

  const labels: ReportLabels = {
    heading: t('vlab.report.heading'),
    student: t('vlab.report.student'),
    date: t('vlab.report.date'),
    objective: t('vlab.report.objective'),
    circuit: t('vlab.report.circuit'),
    procedure: t('vlab.report.procedure'),
    done: t('vlab.report.done'),
    notDone: t('vlab.report.notDone'),
    results: t('vlab.report.results'),
    task: t('vlab.report.task'),
    measured: t('vlab.report.measured'),
    expected: t('vlab.report.expected'),
    error: t('vlab.report.error'),
    notRecorded: t('vlab.report.notRecorded'),
    outsideTolerance: t('vlab.report.outside'),
    observations: t('vlab.report.observations'),
    findings: t('vlab.report.findings'),
    noFindings: t('vlab.report.noFindings'),
    expectedObservations: t('vlab.report.expectedObservations'),
    analysis: t('vlab.report.analysis'),
    questions: t('vlab.report.questions'),
    noAnswer: t('vlab.report.noAnswer'),
    conclusion: t('vlab.report.conclusion'),
    noConclusion: t('vlab.report.noConclusion'),
  };

  // In assessment mode what was wrong with the circuit is not in the report until the experiment is handed in.
  const hidden = doc.settings.mode === 'assessment' && doc.experiment?.submission === undefined;
  const { html, report } = useMemo(() => {
    if (experiment === null) return { html: '', report: undefined };
    const findings = hidden
      ? []
      : [
          ...(progress?.findings ?? []).map((f) => comparisonText(t, f)),
          ...[
            ...structuralFindings(doc, resolveNets(doc)),
            ...(solution?.findings.filter((f) => f.severity === 'warning') ?? []),
          ].map((f) => {
            const fix = FIX_KEY[f.code];
            const main = t(FINDING_KEY[f.code], describeFinding(t, doc, f));
            return fix === undefined ? main : `${main} ${t(fix)}`;
          }),
        ];
    const built = buildReport(experiment, doc, {
      student,
      date,
      findings,
      diagramSvg: renderToStaticMarkup(
        <DiagramSvg doc={experiment.diagram} title={experiment.title} />,
      ),
    });
    // What a right circuit shows is not given in the report of an assessment until it is handed in, as with the findings.
    const made = hidden ? { ...built, expectedObservations: [] } : built;
    return { html: renderReportHtml(made, labels, translator.locale), report: made };
    // The labels change with the language, which `t` follows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [experiment, progress, doc, solution, student, date, t, hidden]);

  if (experiment === null) return null;

  const download = (): void => {
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${experiment.slug}-report.html`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const downloadPdf = (): void => {
    if (report === undefined) return;
    const url = URL.createObjectURL(
      new Blob([new Uint8Array(reportPdf(report, labels))], { type: 'application/pdf' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = `${experiment.slug}-report.pdf`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="vlab-report">
      <div className="row g-3">
        <div className="col-12 col-xl-5">
          <div className="mb-2">
            <label className="form-label small" htmlFor={studentId}>
              {t('vlab.report.studentName')}
            </label>
            <input
              id={studentId}
              className="form-control form-control-sm"
              value={student}
              autoComplete="name"
              onChange={(event) => setStudent(event.target.value)}
            />
          </div>
          {experiment.questions.map((q) => (
            <TextArea
              key={q.id}
              label={q.text}
              rows={2}
              value={doc.experiment?.answers[q.id] ?? ''}
              onCommit={(text) =>
                edit({ type: 'setAnswer', id: q.id, text }, { group: `answer:${q.id}` })
              }
            />
          ))}
          <TextArea
            label={t('vlab.report.conclusionLabel')}
            rows={4}
            value={doc.experiment?.conclusion ?? ''}
            onCommit={(text) => edit({ type: 'setConclusion', text }, { group: 'conclusion' })}
          />
          <div className="d-flex gap-2">
            <button type="button" className="btn btn-sm btn-primary" onClick={download}>
              <i className="bi bi-download" aria-hidden="true" /> {t('vlab.report.download')}
            </button>
            <button type="button" className="btn btn-sm btn-outline-primary" onClick={downloadPdf}>
              <i className="bi bi-file-earmark-pdf" aria-hidden="true" /> {t('vlab.report.pdf')}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary"
              onClick={() => frame.current?.contentWindow?.print()}
            >
              <i className="bi bi-printer" aria-hidden="true" /> {t('vlab.report.print')}
            </button>
          </div>
        </div>
        <div className="col-12 col-xl-7">
          <iframe
            ref={frame}
            title={t('vlab.report.preview')}
            className="vlab-report__frame"
            sandbox="allow-same-origin allow-modals"
            srcDoc={html}
          />
        </div>
      </div>
    </div>
  );
}

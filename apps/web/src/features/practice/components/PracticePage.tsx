import {
  formatValue,
  generateProblem,
  markPractice,
  practiceTopics,
  solveProblem,
} from '@eee/circuit-engine';
import type { Marking, ProblemSolved } from '@eee/circuit-engine';
import { useId, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { api } from '../../../services/apiClient';
import { useAuthStore } from '../../../stores/authStore';
import { useProgressStore } from '../../learning/store/progressStore';
import '../../problems/problems.css';
import { ProblemResultView } from '../../problems/components/ProblemResultView';

const TOPICS = practiceTopics();

function newSeed(): number {
  // Below 2^31 with room to spare: a seed whose answer would be zero is moved on by one, and the server stores 32-bit seeds.
  return Math.floor(Math.random() * (2 ** 31 - 1000));
}

/**
 * Practice problems (docs/01-PRD.md FR-L5): a circuit with fresh values every time, marked by solving the circuit.
 * The expected answer is never stored. A hint tells the student about a wrong sign or a slipped prefix, and the full
 * solution is shown on request.
 */
export function PracticePage() {
  const baseId = useId();
  const [params, setParams] = useSearchParams();
  const first = TOPICS[0]!;
  const requested =
    TOPICS.find(
      (t) => t.template === params.get('template') && t.unknown === params.get('unknown'),
    ) ?? first;
  const seedParam = Number(params.get('seed'));
  const [seed, setSeed] = useState(() =>
    Number.isInteger(seedParam) && seedParam > 0 ? seedParam : newSeed(),
  );
  const topic = requested;
  const ref = useMemo(
    () => ({ template: topic.template, unknown: topic.unknown, seed }),
    [topic.template, topic.unknown, seed],
  );
  const problem = useMemo(() => generateProblem(ref), [ref]);

  const [text, setText] = useState('');
  const [feedback, setFeedback] = useState<Marking | null>(null);
  const [attempts, setAttempts] = useState(0);
  const [solution, setSolution] = useState<ProblemSolved | null>(null);
  const record = useProgressStore((s) => s.recordAttempt);
  const signedIn = useAuthStore((s) => s.status === 'signedIn');
  const [syncNote, setSyncNote] = useState<string | null>(null);
  const score = useProgressStore((s) => s.practice[`${topic.template}/${topic.unknown}`]);

  const start = (template: string, unknown: string): void => {
    const fresh = newSeed();
    setSeed(fresh);
    setParams({ template, unknown, seed: String(fresh) }, { replace: true });
    setText('');
    setFeedback(null);
    setAttempts(0);
    setSolution(null);
  };

  const check = async (): Promise<void> => {
    const marked = markPractice(ref, text);
    if (marked === undefined || problem === undefined) return;
    let marking = marked.marking;
    setSyncNote(null);
    if (signedIn && marking.status !== 'unreadable') {
      // Signed in, the server marks the answer too and records it. Its verdict is the one that counts, in case this
      // page was built with a different engine version than the server runs.
      try {
        const server = await api.attempt({
          template: problem.template,
          unknown: problem.unknown,
          seed: problem.seed,
          answer: text,
        });
        if (server.status !== marking.status && server.status !== 'unreadable') {
          marking =
            server.status === 'correct'
              ? { status: 'correct', value: marking.value, message: server.message }
              : {
                  status: 'incorrect',
                  value: marking.value,
                  kind: 'wrong',
                  message: server.message,
                };
        }
      } catch {
        setSyncNote(
          'Marked here, but not recorded on your account: the server could not be reached.',
        );
      }
    }
    setFeedback(marking);
    if (marking.status === 'unreadable') return;
    // Only the first readable attempt counts toward the score, so retrying does not inflate it.
    if (attempts === 0) record(`${topic.template}/${topic.unknown}`, marking.status === 'correct');
    setAttempts((n) => n + 1);
  };

  const reveal = (): void => {
    if (problem === undefined) return;
    const result = solveProblem({
      template: problem.template,
      unknown: problem.unknown,
      values: problem.values,
    });
    if (result.status === 'ok') setSolution(result);
  };

  if (problem === undefined) {
    return (
      <section className="panel" role="alert">
        This problem could not be set up.
      </section>
    );
  }

  const correct = feedback?.status === 'correct';
  return (
    <>
      <h1 className="h4">Practice Problems</h1>
      <p className="text-secondary">
        Every problem has new values, and your answer is checked by solving the circuit.
      </p>
      <div className="row g-3">
        <div className="col-12 col-lg-6">
          <section className="panel" aria-label="The problem">
            <label className="form-label small" htmlFor={`${baseId}-topic`}>
              Topic
            </label>
            <select
              id={`${baseId}-topic`}
              className="form-select form-select-sm mb-2"
              value={`${topic.template}/${topic.unknown}`}
              onChange={(event) => {
                const [template, unknown] = event.target.value.split('/');
                start(template!, unknown!);
              }}
            >
              {TOPICS.map((t) => (
                <option key={`${t.template}/${t.unknown}`} value={`${t.template}/${t.unknown}`}>
                  {t.templateName}: {t.label}
                </option>
              ))}
            </select>

            <p>{problem.statement}</p>
            <pre className="solver__diagram mono small" aria-label="Diagram of the circuit">
              {problem.diagram}
            </pre>
            <p className="fw-semibold mb-2">
              Find: {problem.find.label}
              {problem.find.unit !== '' ? ` (in ${problem.find.unit})` : ''}.
            </p>

            <label className="form-label small" htmlFor={`${baseId}-answer`}>
              Your answer
            </label>
            <div className="input-group input-group-sm mb-2">
              <input
                id={`${baseId}-answer`}
                className="form-control mono"
                value={text}
                autoComplete="off"
                placeholder="for example 4.7k or 25m"
                disabled={correct}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void check();
                }}
              />
              {problem.find.unit !== '' && (
                <span className="input-group-text">{problem.find.unit}</span>
              )}
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void check()}
                disabled={correct}
              >
                Check
              </button>
            </div>
            <div className="d-flex gap-2">
              <button
                type="button"
                className="btn btn-outline-secondary btn-sm"
                onClick={reveal}
                disabled={solution !== null}
              >
                Show the solution
              </button>
              <button
                type="button"
                className="btn btn-outline-primary btn-sm"
                onClick={() => start(topic.template, topic.unknown)}
              >
                New problem
              </button>
            </div>
            {score !== undefined && (
              <p className="small text-secondary mt-2 mb-0">
                On this topic: {score.correct} of {score.attempts} right the first time.
              </p>
            )}
          </section>
        </div>
        <div className="col-12 col-lg-6">
          <section className="panel" aria-label="Result" aria-live="polite">
            {syncNote !== null && <p className="small text-warning mb-2">{syncNote}</p>}
            {feedback === null && solution === null && (
              <p className="small text-secondary mb-0">Type an answer and press Check.</p>
            )}
            {feedback !== null && (
              <div
                className={`alert py-2 small ${correct ? 'alert-success' : feedback.status === 'unreadable' ? 'alert-warning' : 'alert-danger'}`}
                role={correct ? 'status' : 'alert'}
              >
                {correct && problem !== undefined && <strong>Correct. </strong>}
                {!correct && feedback.message}
                {correct &&
                  `Your answer, ${formatValue(feedback.value, problem.find.unit)}, is within the tolerance.`}
              </div>
            )}
            {solution !== null && <ProblemResultView solved={solution} />}
          </section>
        </div>
      </div>
    </>
  );
}

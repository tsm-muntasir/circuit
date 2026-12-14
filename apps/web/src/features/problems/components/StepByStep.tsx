import { markAnswer } from '@eee/circuit-engine';
import type { Marking, Step } from '@eee/circuit-engine';
import { useId, useState } from 'react';
import { MathBlock } from '../../analysis/components/MathBlock';
import '../../analysis/components/analysis.css';
import '../problems.css';

interface StepByStepProps {
  steps: readonly Step[];
}

/**
 * Step-by-step learning mode (docs/01-PRD.md FR-L4). The working is revealed one step at a time. Where a step has
 * a value the student can find, they are asked for it first, and the working stays hidden until they have answered
 * or asked to see it, so the text never gives the number away.
 */
export function StepByStep({ steps }: StepByStepProps) {
  const baseId = useId();
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [text, setText] = useState('');
  const [feedback, setFeedback] = useState<Marking | null>(null);
  const [firstTry, setFirstTry] = useState(0);
  const [asked, setAsked] = useState(0);
  const [attempts, setAttempts] = useState(0);

  const finished = index >= steps.length;
  const step: Step | undefined = steps[index];
  const question = step?.answer;
  const showing = step !== undefined && (question === undefined || revealed);

  const next = (): void => {
    setIndex((i) => i + 1);
    setRevealed(false);
    setText('');
    setFeedback(null);
    setAttempts(0);
  };

  const check = (): void => {
    if (question === undefined) return;
    const result = markAnswer({
      text,
      expected: question.quantity,
      relTol: Math.max(question.relTol, 0.01),
    });
    setFeedback(result);
    if (result.status === 'unreadable') return;
    if (attempts === 0) {
      setAsked((n) => n + 1);
      if (result.status === 'correct') setFirstTry((n) => n + 1);
    }
    setAttempts((n) => n + 1);
    if (result.status === 'correct') setRevealed(true);
  };

  return (
    <section aria-label="Step by step learning mode" className="learning-steps">
      <ol className="steps">
        {steps.slice(0, Math.min(index, steps.length)).map((done) => (
          <li key={done.id} className={`steps__item steps__item--${done.kind}`}>
            <div className="fw-semibold small">{done.title}</div>
            <p className="small mb-1">{done.text}</p>
            {done.latex?.map((line) => (
              <MathBlock key={line} latex={line} />
            ))}
          </li>
        ))}
        {step !== undefined && (
          <li
            className={`steps__item steps__item--${step.kind} steps__item--current`}
            aria-current="step"
          >
            <div className="fw-semibold small">{step.title}</div>
            {showing ? (
              <>
                {feedback?.status === 'correct' && (
                  <p className="small text-success mb-1" role="status">
                    <i className="bi bi-check-circle" aria-hidden="true" /> Correct.
                  </p>
                )}
                <p className="small mb-1">{step.text}</p>
                {step.latex?.map((line) => (
                  <MathBlock key={line} latex={line} />
                ))}
              </>
            ) : (
              <div className="mt-1">
                <label className="form-label small" htmlFor={`${baseId}-answer`}>
                  What do you get for this step? Your answer
                  {question !== undefined && question.quantity.unit !== ''
                    ? ` in ${question.quantity.unit}`
                    : ''}
                </label>
                <div className="input-group input-group-sm mb-1">
                  <input
                    id={`${baseId}-answer`}
                    className="form-control mono"
                    value={text}
                    autoComplete="off"
                    onChange={(event) => setText(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') check();
                    }}
                  />
                  <button type="button" className="btn btn-primary" onClick={check}>
                    Check
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline-secondary"
                    onClick={() => setRevealed(true)}
                  >
                    Show working
                  </button>
                </div>
                {feedback !== null && feedback.status !== 'correct' && (
                  <p className="small text-danger mb-0" role="alert">
                    {feedback.message}
                  </p>
                )}
              </div>
            )}
          </li>
        )}
      </ol>
      {!finished && showing && (
        <button type="button" className="btn btn-sm btn-primary" onClick={next}>
          {index === steps.length - 1 ? 'Finish' : 'Next step'}
        </button>
      )}
      {finished && (
        <p className="small mb-0" role="status">
          Finished.{' '}
          {asked > 0
            ? `You found ${firstTry} of ${asked} answers on the first try.`
            : 'Nothing was asked of you in this solution.'}
        </p>
      )}
    </section>
  );
}

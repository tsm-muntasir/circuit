import type { Step } from '@eee/circuit-engine';
import { MathBlock } from '../../analysis/components/MathBlock';
import '../../analysis/components/analysis.css';
import '../problems.css';

/** The steps of a solution, each with its text and its typeset equations. */
export function StepList({ steps }: { steps: readonly Step[] }) {
  return (
    <ol className="steps">
      {steps.map((step) => (
        <li key={step.id} className={`steps__item steps__item--${step.kind}`}>
          <div className="fw-semibold small">{step.title}</div>
          <p className="small mb-1">{step.text}</p>
          {step.latex?.map((line) => (
            <MathBlock key={line} latex={line} />
          ))}
        </li>
      ))}
    </ol>
  );
}

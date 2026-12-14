import { formatValue } from '@eee/circuit-engine';
import type { ProblemSolved } from '@eee/circuit-engine';
import { useState } from 'react';
import { VerificationBadge } from '../../analysis/components/VerificationBadge';
import { StepByStep } from './StepByStep';
import { StepList } from './StepList';

interface ProblemResultViewProps {
  solved: ProblemSolved;
  /** Offer the step-by-step learning mode. */
  allowLearningMode?: boolean;
}

/** The answer to a template problem with its method, its working and its verdict. */
export function ProblemResultView({ solved, allowLearningMode = true }: ProblemResultViewProps) {
  const [learning, setLearning] = useState(false);
  return (
    <div className="results">
      <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
        <h3 className="h6 mb-0">{solved.template.name}</h3>
        <VerificationBadge report={solved.verification} />
      </div>
      <p className="mb-1">
        <span className="text-secondary">{solved.unknown.label}</span>{' '}
        {learning ? (
          <em className="small" data-testid="answer-hidden">
            hidden while you work through the steps
          </em>
        ) : (
          <strong className="mono" data-testid="answer">
            {formatValue(solved.answer.value, solved.answer.unit)}
          </strong>
        )}
      </p>
      <p className="small mb-2">
        <span className="fw-semibold">Method: {solved.method.label}.</span> {solved.method.reason}
      </p>
      {allowLearningMode && (
        <div className="form-check form-switch mb-2">
          <input
            id="learning-mode"
            className="form-check-input"
            type="checkbox"
            role="switch"
            checked={learning}
            onChange={(event) => setLearning(event.target.checked)}
          />
          <label className="form-check-label small" htmlFor="learning-mode">
            Learning mode: reveal the working one step at a time
          </label>
        </div>
      )}
      <h4 className="h6">Working</h4>
      {learning ? (
        <StepByStep key={solved.steps.length} steps={solved.steps} />
      ) : (
        <StepList steps={solved.steps} />
      )}
    </div>
  );
}

import type { VerificationReport } from '@eee/circuit-engine';

/**
 * Shows whether a result passed its own checks. It is never hidden: an unverified result says so
 * and names the checks that failed (docs/06 section 3).
 */
export function VerificationBadge({ report }: { report: VerificationReport | null }) {
  if (report === null) return null;
  const failed = report.checks.filter((c) => !c.passed);
  return (
    <details className="verification">
      <summary>
        {report.verified ? (
          <span className="badge text-bg-success">
            <i className="bi bi-patch-check-fill" aria-hidden="true" /> Verified
          </span>
        ) : (
          <span className="badge text-bg-warning">
            <i className="bi bi-exclamation-triangle-fill" aria-hidden="true" /> Not verified
          </span>
        )}{' '}
        <span className="small text-secondary">
          {report.verified
            ? `${report.checks.length} checks passed`
            : `${failed.length} of ${report.checks.length} checks failed`}
        </span>
      </summary>
      <ul className="verification__list small">
        {report.checks.map((check) => (
          <li key={check.id}>
            <i
              className={`bi bi-${check.passed ? 'check-circle' : 'x-circle'}`}
              aria-hidden="true"
            />
            <span className="visually-hidden">{check.passed ? 'Passed: ' : 'Failed: '}</span>{' '}
            {check.label}
            {check.note !== undefined && <span className="text-secondary"> ({check.note})</span>}
          </li>
        ))}
      </ul>
    </details>
  );
}

import type { VerificationReport } from '@eee/circuit-engine';
import { useT } from '../../../i18n';

/**
 * Shows whether a result passed its own checks. It is never hidden: an unverified result says so
 * and names the checks that failed (docs/06 section 3).
 */
export function VerificationBadge({ report }: { report: VerificationReport | null }) {
  const t = useT();
  if (report === null) return null;
  const failed = report.checks.filter((c) => !c.passed);
  return (
    <details className="verification">
      <summary>
        {report.verified ? (
          <span className="badge text-bg-success">
            <i className="bi bi-patch-check-fill" aria-hidden="true" /> {t('runs.verified')}
          </span>
        ) : (
          <span className="badge text-bg-warning">
            <i className="bi bi-exclamation-triangle-fill" aria-hidden="true" />{' '}
            {t('runs.unverified')}
          </span>
        )}{' '}
        <span className="small text-secondary">
          {report.verified
            ? t('analysis.verify.passed', { count: report.checks.length })
            : t('analysis.verify.failed', { failed: failed.length, count: report.checks.length })}
        </span>
      </summary>
      <ul className="verification__list small">
        {report.checks.map((check) => (
          <li key={check.id}>
            <i
              className={`bi bi-${check.passed ? 'check-circle' : 'x-circle'}`}
              aria-hidden="true"
            />
            <span className="visually-hidden">
              {check.passed ? t('analysis.verify.checkPassed') : t('analysis.verify.checkFailed')}
            </span>{' '}
            {check.label}
            {check.note !== undefined && <span className="text-secondary"> ({check.note})</span>}
          </li>
        ))}
      </ul>
    </details>
  );
}

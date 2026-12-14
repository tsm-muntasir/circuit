import type { CalcResult, Calculator } from '@eee/calculators';
import { MathBlock } from '../../analysis/components/MathBlock';
import { VerificationBadge } from '../../analysis/components/VerificationBadge';

interface CalculatorResultProps {
  calculator: Calculator;
  result: CalcResult | null;
}

/** The answer, the working, and the verdict. A result that failed its own checks says so. */
export function CalculatorResult({ calculator, result }: CalculatorResultProps) {
  if (result === null) {
    return (
      <section className="panel" aria-labelledby="formulas-title">
        <h2 id="formulas-title" className="h6">
          Formulas
        </h2>
        {calculator.formulas.map((formula) => (
          <MathBlock key={formula} latex={formula} />
        ))}
        <p className="small text-secondary mb-0">
          Fill in the values and press Calculate. Values can use engineering notation, such as 4.7k
          or 10u.
        </p>
      </section>
    );
  }

  if (!result.ok) {
    const general = result.errors.filter((e) => e.field === undefined);
    return (
      <section className="panel" aria-labelledby="result-title">
        <h2 id="result-title" className="h6">
          Result
        </h2>
        <div className="alert alert-danger py-2 small mb-0" role="alert">
          <strong>This could not be calculated.</strong>
          <ul className="mb-0">
            {result.errors.map((error) => (
              <li key={`${error.field ?? ''}${error.message}`}>{error.message}</li>
            ))}
          </ul>
          {general.length === 0 && <span className="visually-hidden">See the marked fields.</span>}
        </div>
      </section>
    );
  }

  return (
    <section className="panel" aria-labelledby="result-title">
      <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
        <h2 id="result-title" className="h6 mb-0">
          Result
        </h2>
        <VerificationBadge report={result.verification} />
      </div>

      {result.warnings.map((warning) => (
        <div key={warning} className="alert alert-warning py-1 small" role="status">
          {warning}
        </div>
      ))}

      {result.outputs.length > 0 && (
        <table className="table table-sm small results__answers">
          <caption className="visually-hidden">Results</caption>
          <tbody>
            {result.outputs.map((output) => (
              <tr key={output.key}>
                <th scope="row">{output.label}</th>
                <td className="mono">{output.text}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {result.notes.length > 0 && (
        <dl className="small mb-2">
          {result.notes.map((note) => (
            <div key={note.label} className="d-flex gap-2">
              <dt className="fw-semibold">{note.label}</dt>
              <dd className="mono mb-0">{note.text}</dd>
            </div>
          ))}
        </dl>
      )}

      {result.steps.length > 0 && (
        <section aria-label="Working">
          <h3 className="h6">Working</h3>
          <ol className="steps">
            {result.steps.map((step) => (
              <li key={step.id} className={`steps__item steps__item--${step.kind}`}>
                <div className="fw-semibold small">{step.title}</div>
                <p className="small mb-1">{step.text}</p>
                {step.latex?.map((line) => (
                  <MathBlock key={line} latex={line} />
                ))}
              </li>
            ))}
          </ol>
        </section>
      )}

      <details className="mt-2">
        <summary className="small fw-semibold">Formulas</summary>
        {calculator.formulas.map((formula) => (
          <MathBlock key={formula} latex={formula} />
        ))}
      </details>
    </section>
  );
}

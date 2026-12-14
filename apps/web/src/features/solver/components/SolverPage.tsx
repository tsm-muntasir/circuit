import { TEMPLATES, findTemplate, solveProblem } from '@eee/circuit-engine';
import type { ProblemResult } from '@eee/circuit-engine';
import { useId, useState } from 'react';
import '../../problems/problems.css';
import { ProblemResultView } from '../../problems/components/ProblemResultView';
import { buildProblemRequest, defaultTexts } from '../logic/form';
import type { FormError } from '../logic/form';

/**
 * The Problem Solver (docs/01-PRD.md FR-P1 and FR-P2): choose a known circuit, enter its values, and choose what to
 * find. The solver says what is known, picks a method and says why, and shows a verified solution.
 */
export function SolverPage() {
  const baseId = useId();
  const [templateId, setTemplateId] = useState(TEMPLATES[0]!.id);
  const template = findTemplate(templateId)!;
  const [texts, setTexts] = useState<Record<string, string>>(() => defaultTexts(TEMPLATES[0]!));
  const [unknown, setUnknown] = useState(TEMPLATES[0]!.unknowns[0]!.id);
  const [errors, setErrors] = useState<FormError[]>([]);
  const [result, setResult] = useState<ProblemResult | null>(null);

  const choose = (id: string): void => {
    const next = findTemplate(id)!;
    setTemplateId(id);
    setTexts(defaultTexts(next));
    setUnknown(next.unknowns[0]!.id);
    setErrors([]);
    setResult(null);
  };

  const solve = (): void => {
    const built = buildProblemRequest(template, unknown, texts);
    if (!built.ok) {
      setErrors(built.errors);
      setResult(null);
      return;
    }
    setErrors([]);
    setResult(solveProblem(built.request));
  };

  const errorOf = (key: string): string | undefined => errors.find((e) => e.field === key)?.message;
  const serverErrors = result?.status === 'invalid' ? result.errors : [];

  return (
    <>
      <h1 className="h4">Circuit Solver</h1>
      <p className="text-secondary">
        Choose a circuit, enter its values and say what to find. The solver chooses a method,
        explains why, and checks its answer more than one way.
      </p>
      <div className="row g-3">
        <div className="col-12 col-lg-5">
          <section className="panel" aria-label="The problem">
            <label className="form-label small" htmlFor={`${baseId}-template`}>
              Circuit
            </label>
            <select
              id={`${baseId}-template`}
              className="form-select form-select-sm mb-2"
              value={templateId}
              onChange={(event) => choose(event.target.value)}
            >
              {TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <p className="small text-secondary">{template.summary}</p>
            <pre className="solver__diagram mono small" aria-label="Diagram of the circuit">
              {template.diagram}
            </pre>

            {template.params.map((param) => {
              const id = `${baseId}-${param.key}`;
              const message =
                errorOf(param.key) ?? serverErrors.find((e) => e.field === param.key)?.message;
              return (
                <div className="mb-2" key={param.key}>
                  <label className="form-label small mb-1" htmlFor={id}>
                    {param.label}
                  </label>
                  <div className="input-group input-group-sm">
                    <input
                      id={id}
                      className={`form-control mono${message !== undefined ? ' is-invalid' : ''}`}
                      value={texts[param.key] ?? ''}
                      autoComplete="off"
                      aria-invalid={message !== undefined}
                      onChange={(event) =>
                        setTexts((t) => ({ ...t, [param.key]: event.target.value }))
                      }
                    />
                    {param.unit !== '' && <span className="input-group-text">{param.unit}</span>}
                  </div>
                  {message !== undefined && (
                    <div className="invalid-feedback d-block">{message}</div>
                  )}
                </div>
              );
            })}

            <label className="form-label small mt-2" htmlFor={`${baseId}-unknown`}>
              Find
            </label>
            <select
              id={`${baseId}-unknown`}
              className="form-select form-select-sm mb-3"
              value={unknown}
              onChange={(event) => setUnknown(event.target.value)}
            >
              {template.unknowns.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.label}
                </option>
              ))}
            </select>
            <button type="button" className="btn btn-primary btn-sm" onClick={solve}>
              <i className="bi bi-play-fill" aria-hidden="true" /> Solve
            </button>
          </section>
        </div>
        <div className="col-12 col-lg-7">
          <section className="panel" aria-label="The solution">
            {result === null && errors.length === 0 && (
              <p className="small text-secondary mb-0">Press Solve to see the solution.</p>
            )}
            {errors.length > 0 && (
              <div className="alert alert-danger py-2 small mb-0" role="alert">
                <strong>Some values need fixing.</strong>
                <ul className="mb-0">
                  {errors.map((e) => (
                    <li key={`${e.field}${e.message}`}>{e.message}</li>
                  ))}
                </ul>
              </div>
            )}
            {result?.status === 'invalid' && (
              <div className="alert alert-danger py-2 small mb-0" role="alert">
                <strong>Some values need fixing.</strong>
                <ul className="mb-0">
                  {result.errors.map((e) => (
                    <li key={`${e.field ?? ''}${e.message}`}>{e.message}</li>
                  ))}
                </ul>
              </div>
            )}
            {result?.status === 'failed' && (
              <div className="alert alert-danger py-2 small mb-0" role="alert">
                <strong>This could not be solved.</strong>
                <ul className="mb-0">
                  {result.reasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              </div>
            )}
            {result?.status === 'ok' && <ProblemResultView solved={result} />}
          </section>
        </div>
      </div>
    </>
  );
}

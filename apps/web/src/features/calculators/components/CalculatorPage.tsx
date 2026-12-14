import { EXAMPLES, defaultInputs, findCalculator } from '@eee/calculators';
import type { CalcResult } from '@eee/calculators';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { NotFoundPage } from '../../../pages/NotFoundPage';
import { api } from '../../../services/apiClient';
import { useAuthStore } from '../../../stores/authStore';
import { FavoriteStar } from '../../favorites/FavoriteStar';
import { CalculatorForm } from './CalculatorForm';
import { CalculatorResult } from './CalculatorResult';

/** One calculator: its form on the left and its result on the right. */
export function CalculatorPage() {
  const { id = '' } = useParams();
  const calculator = useMemo(() => findCalculator(id), [id]);
  if (calculator === undefined) return <NotFoundPage />;
  // Remount when the calculator changes, so values and results never leak from one to another.
  return <CalculatorView key={calculator.id} calculatorId={calculator.id} />;
}

function CalculatorView({ calculatorId }: { calculatorId: string }) {
  const calculator = findCalculator(calculatorId)!;
  const [values, setValues] = useState<Record<string, string>>(() => defaultInputs(calculator));
  const [result, setResult] = useState<CalcResult | null>(null);
  const signedIn = useAuthStore((s) => s.status === 'signedIn');
  // Opening a calculator counts as using it, for the dashboard's recent tools. Failing to note it is harmless.
  useEffect(() => {
    if (signedIn) void api.recordToolUse(`calc.${calculatorId}`).catch(() => undefined);
  }, [signedIn, calculatorId]);

  const run = (inputs: Record<string, string>): void => setResult(calculator.calculate(inputs));

  return (
    <>
      <nav aria-label="Breadcrumb" className="small mb-2">
        <Link to="/calculators">Engineering Calculators</Link>
      </nav>
      <h1 className="h4">
        {calculator.name}{' '}
        <FavoriteStar kind="tool" id={`calc.${calculator.id}`} name={calculator.name} />
      </h1>
      <p className="text-secondary">{calculator.summary}</p>
      <div className="row g-3">
        <div className="col-12 col-lg-5">
          <section className="panel" aria-label="Inputs">
            <CalculatorForm
              calculator={calculator}
              values={values}
              errors={result !== null && !result.ok ? result.errors : []}
              onChange={(key, value) => setValues((current) => ({ ...current, [key]: value }))}
              onCalculate={() => run(values)}
              onExample={() => {
                const example = { ...defaultInputs(calculator), ...EXAMPLES[calculator.id] };
                setValues(example);
                run(example);
              }}
            />
          </section>
        </div>
        <div className="col-12 col-lg-7">
          <CalculatorResult calculator={calculator} result={result} />
        </div>
      </div>
    </>
  );
}

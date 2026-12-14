import { CALCULATORS, CATEGORY_LABELS } from '@eee/calculators';
import type { CalcCategory } from '@eee/calculators';
import { useId, useState } from 'react';
import { Link } from 'react-router';

const ORDER: CalcCategory[] = ['basic', 'components', 'ac', 'power', 'conversion'];

/** The twenty calculators, grouped, with a search box. */
export function CalculatorsPage() {
  const [query, setQuery] = useState('');
  const searchId = useId();
  const needle = query.trim().toLowerCase();
  const shown = CALCULATORS.filter(
    (c) => needle === '' || `${c.name} ${c.summary}`.toLowerCase().includes(needle),
  );

  return (
    <>
      <h1 className="h4">Engineering Calculators</h1>
      <p className="text-secondary">
        Every calculator shows its working and checks its own answer a second way, often with the
        circuit engine.
      </p>
      <div className="mb-3" style={{ maxWidth: '24rem' }}>
        <label className="form-label small" htmlFor={searchId}>
          Search calculators
        </label>
        <input
          id={searchId}
          type="search"
          className="form-control form-control-sm"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      {shown.length === 0 && <p role="status">No calculator matches “{query}”.</p>}
      {ORDER.map((category) => {
        const group = shown.filter((c) => c.category === category);
        if (group.length === 0) return null;
        return (
          <section key={category} className="mb-3" aria-labelledby={`cat-${category}`}>
            <h2 id={`cat-${category}`} className="h6">
              {CATEGORY_LABELS[category]}
            </h2>
            <div className="row g-2">
              {group.map((calculator) => (
                <div className="col-12 col-md-6 col-xl-4" key={calculator.id}>
                  <Link
                    to={`/calculators/${calculator.id}`}
                    className="panel d-block text-decoration-none h-100"
                  >
                    <div className="fw-semibold">{calculator.name}</div>
                    <div className="small text-secondary">{calculator.summary}</div>
                  </Link>
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </>
  );
}

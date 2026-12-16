import { EXPERIMENTS } from '@eee/lab-experiments';
import type { Experiment } from '@eee/lab-experiments';
import { Link } from 'react-router';
import { useT } from '../../../i18n';
import { EXPERIMENT_GROUP_NAME as GROUP_NAME } from '../names';

const GROUP_ORDER: readonly Experiment['group'][] = [
  'basic',
  'theorems',
  'ac',
  'electronics',
  'digital',
];

/** The experiments, by group. Each is a page of its own, and a button that sets the bench up for it. */
export function ExperimentsPage() {
  const t = useT();
  return (
    <div className="container-lg py-3">
      <h1 className="h3">{t('vlab.exp.title')}</h1>
      <p className="text-secondary">{t('vlab.exp.intro')}</p>
      <p>
        <Link to="/virtual-lab">{t('vlab.exp.toBench')}</Link>
      </p>
      {GROUP_ORDER.map((group) => {
        const list = EXPERIMENTS.filter((e) => e.group === group);
        if (list.length === 0) return null;
        return (
          <section key={group} aria-labelledby={`vlab-group-${group}`} className="mb-4">
            <h2 id={`vlab-group-${group}`} className="h5">
              {t(GROUP_NAME[group])}
            </h2>
            <div className="row g-3">
              {list.map((e) => (
                <div key={e.slug} className="col-12 col-md-6">
                  <article className="panel h-100 p-3">
                    <h3 className="h6 mb-1">
                      <Link to={`/virtual-lab/experiments/${e.slug}`}>{e.title}</Link>
                    </h3>
                    <p className="small text-secondary mb-1">
                      {t('vlab.exp.level', { level: e.level })} ·{' '}
                      {t('vlab.exp.minutes', { minutes: e.minutes })}
                    </p>
                    <p className="small mb-0">{e.objective}</p>
                  </article>
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

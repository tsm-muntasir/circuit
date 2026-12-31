import { findExperiment } from '@eee/lab-experiments';
import { Link, useNavigate, useParams } from 'react-router';
import { useT } from '../../../i18n';
import { MathBlock } from '../../analysis/components/MathBlock';
import { useBenchStore } from '../state/benchStore';
import { benchHasWork, startExperiment } from '../state/experimentStore';
import { DiagramSvg } from './DiagramSvg';
import { EXPERIMENT_GROUP_NAME as GROUP_NAME } from '../names';

/** One experiment: what it is for, what it needs, the theory, the circuit, the steps, and a button to set the bench up. */
export function ExperimentPage() {
  const t = useT();
  const { slug = '' } = useParams();
  const navigate = useNavigate();
  const experiment = findExperiment(slug);
  const current = useBenchStore((s) => s.history.present);
  if (experiment === undefined) {
    return (
      <div className="container-lg py-3">
        <h1 className="h3">{t('vlab.exp.notFound')}</h1>
        <p>
          <Link to="/virtual-lab/experiments">{t('vlab.exp.toList')}</Link>
        </p>
      </div>
    );
  }

  const ongoing = current.experiment?.slug === experiment.slug;
  const start = (): void => {
    if (benchHasWork(current) && !window.confirm(t('vlab.exp.startConfirm'))) return;
    startExperiment(experiment.slug);
    void navigate('/virtual-lab');
  };

  return (
    <div className="container-lg py-3 vlab-experiment-page">
      <nav aria-label={t('vlab.exp.crumbs')} className="small mb-2">
        <Link to="/virtual-lab/experiments">{t('vlab.exp.title')}</Link>
      </nav>
      <h1 className="h3">{experiment.title}</h1>
      <p className="text-secondary">
        {t(GROUP_NAME[experiment.group])} · {t('vlab.exp.level', { level: experiment.level })} ·{' '}
        {t('vlab.exp.minutes', { minutes: experiment.minutes })}
      </p>
      <div className="d-flex flex-wrap gap-2 mb-3">
        {ongoing && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void navigate('/virtual-lab')}
          >
            {t('vlab.exp.continue')}
          </button>
        )}
        <button
          type="button"
          className={`btn ${ongoing ? 'btn-outline-secondary' : 'btn-primary'}`}
          onClick={start}
        >
          {t(ongoing ? 'vlab.exp.startAgain' : 'vlab.exp.start')}
        </button>
      </div>

      <h2 className="h5">{t('vlab.exp.objective')}</h2>
      <p>{experiment.objective}</p>

      <h2 className="h5">{t('vlab.exp.needs')}</h2>
      <ul>
        {[...experiment.requires.parts, ...experiment.requires.instruments].map((need) => (
          <li key={need}>{need}</li>
        ))}
      </ul>

      <h2 className="h5">{t('vlab.exp.theory')}</h2>
      {experiment.theory.map((block, i) =>
        block.kind === 'p' ? (
          <p key={i}>{block.text}</p>
        ) : block.kind === 'math' ? (
          <MathBlock key={i} latex={block.latex} />
        ) : (
          <ul key={i}>
            {block.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        ),
      )}

      <h2 className="h5">{t('vlab.exp.circuit')}</h2>
      <figure className="panel p-2">
        <DiagramSvg
          doc={experiment.diagram}
          title={t('vlab.exp.circuitLabel', { title: experiment.title })}
        />
      </figure>

      <h2 className="h5">{t('vlab.exp.procedure')}</h2>
      <ol>
        {experiment.steps.map((s) => (
          <li key={s.id}>{s.text}</li>
        ))}
      </ol>

      <h2 className="h5">{t('vlab.exp.readingsTitle')}</h2>
      <ul>
        {experiment.tasks.map((task) => (
          <li key={task.id}>{task.label}</li>
        ))}
      </ul>

      {experiment.expectedObservations !== undefined && (
        <>
          <h2 className="h5">{t('vlab.exp.observations')}</h2>
          <ul>
            {experiment.expectedObservations.map((o) => (
              <li key={o}>{o}</li>
            ))}
          </ul>
        </>
      )}

      {experiment.equations !== undefined && (
        <>
          <h2 className="h5">{t('vlab.exp.equations')}</h2>
          <dl>
            {experiment.equations.map((eq) => (
              <div key={eq.label}>
                <dt className="small fw-normal text-secondary">{eq.label}</dt>
                <dd>
                  <MathBlock latex={eq.latex} />
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}

      {experiment.analysis !== undefined && (
        <>
          <h2 className="h5">{t('vlab.exp.analysis')}</h2>
          {experiment.analysis.map((block, i) =>
            block.kind === 'p' ? (
              <p key={i}>{block.text}</p>
            ) : block.kind === 'math' ? (
              <MathBlock key={i} latex={block.latex} />
            ) : (
              <ul key={i}>
                {block.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            ),
          )}
        </>
      )}

      <h2 className="h5">{t('vlab.exp.questions')}</h2>
      <ol>
        {experiment.questions.map((q) => (
          <li key={q.id}>{q.text}</li>
        ))}
      </ol>
    </div>
  );
}

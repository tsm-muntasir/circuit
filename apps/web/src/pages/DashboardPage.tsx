import { SUBJECTS, lessonsOf } from '@eee/content';
import { findCalculator } from '@eee/calculators';
import type { DashboardSummary, ProjectSummary } from '@eee/schemas';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ApiStatusCard } from '../features/dashboard/ApiStatusCard';
import { LESSONS } from '../features/learning/lessons';
import { useProgressStore } from '../features/learning/store/progressStore';
import { useT, useTranslator } from '../i18n';
import type { MessageKey } from '../i18n';
import { api, errorMessage } from '../services/apiClient';
import { useAuthStore } from '../stores/authStore';

const QUICK_ACTIONS: readonly { to: string; label: MessageKey; icon: string }[] = [
  { to: '/designer', label: 'dashboard.action.designer', icon: 'diagram-3' },
  { to: '/solver', label: 'dashboard.action.solver', icon: 'calculator' },
  { to: '/simulation', label: 'dashboard.action.simulation', icon: 'activity' },
  { to: '/calculators', label: 'dashboard.action.calculators', icon: 'cpu' },
  { to: '/learning', label: 'dashboard.action.learning', icon: 'book' },
  { to: '/practice', label: 'dashboard.action.practice', icon: 'patch-question' },
];

function RecentProjects() {
  const t = useT();
  const { date } = useTranslator();
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api
      .listProjects({ sort: 'updatedAt', pageSize: 5 })
      .then((page) => {
        setProjects(page.data);
        setTotal(page.total);
      })
      .catch((caught: unknown) => setError(errorMessage(caught)));
  }, []);
  return (
    <section className="panel h-100" aria-labelledby="recent-title">
      <div className="d-flex align-items-center mb-2">
        <h2 id="recent-title" className="h6 mb-0 me-auto">
          {t('dashboard.recent.title')}
        </h2>
        <Link to="/projects" className="small">
          {total > 0 ? t('dashboard.recent.allCount', { count: total }) : t('dashboard.recent.all')}
        </Link>
      </div>
      {error !== null && <p className="small text-danger mb-0">{error}</p>}
      {projects === null && error === null && (
        <p className="small text-secondary mb-0">{t('shell.loading')}</p>
      )}
      {projects !== null && projects.length === 0 && (
        <p className="small text-secondary mb-0">{t('dashboard.recent.empty')}</p>
      )}
      {projects !== null && projects.length > 0 && (
        <ul className="list-unstyled mb-0">
          {projects.map((p) => (
            <li key={p.id} className="d-flex gap-2 py-1">
              <Link to={`/designer?project=${p.id}`} className="me-auto text-truncate">
                {p.name}
              </Link>
              <span className="small text-secondary">
                {date(p.updatedAt, { dateStyle: 'medium' })}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** A tool id such as `calc.ohm` as the name a person knows it by. */
function toolName(toolId: string): string {
  return toolId.startsWith('calc.') ? (findCalculator(toolId.slice(5))?.name ?? toolId) : toolId;
}

function toolLink(toolId: string): string | null {
  return toolId.startsWith('calc.') && findCalculator(toolId.slice(5)) !== undefined
    ? `/calculators/${toolId.slice(5)}`
    : null;
}

/** Saved simulations and the signed-in user's favourite and recent tools. */
function Extras() {
  const t = useT();
  const { date } = useTranslator();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    api
      .dashboard()
      .then(setSummary)
      .catch(() => setFailed(true));
  }, []);
  const tool = (toolId: string) => {
    const to = toolLink(toolId);
    return to === null ? toolName(toolId) : <Link to={to}>{toolName(toolId)}</Link>;
  };
  return (
    <>
      <div className="col-12 col-lg-6">
        <section className="panel h-100" aria-labelledby="runs-title">
          <h2 id="runs-title" className="h6">
            {t('dashboard.runs.title')}
          </h2>
          {failed && <p className="small text-danger mb-0">{t('dashboard.loadFailed')}</p>}
          {summary !== null && summary.savedSimulations.length === 0 && (
            <p className="small text-secondary mb-0">{t('dashboard.runs.empty')}</p>
          )}
          <ul className="list-unstyled mb-0">
            {(summary?.savedSimulations ?? []).map((run) => (
              <li key={run.id} className="d-flex gap-2 py-1">
                <span className="me-auto text-truncate">
                  {run.kind === 'transient' && run.status === 'completed' ? (
                    <Link to={`/simulation?run=${run.id}`}>
                      {t('dashboard.runs.in', {
                        kind: t(`runs.kind.${run.kind}` as MessageKey),
                        project: run.projectName ?? '',
                      })}
                    </Link>
                  ) : (
                    t('dashboard.runs.in', {
                      kind: t(`runs.kind.${run.kind}` as MessageKey),
                      project: run.projectName ?? '',
                    })
                  )}
                </span>
                <span className="small text-secondary">
                  {date(run.createdAt, { dateStyle: 'medium' })}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <div className="col-12 col-lg-6">
        <section className="panel h-100" aria-labelledby="tools-title">
          <h2 id="tools-title" className="h6">
            {t('dashboard.tools.title')}
          </h2>
          {summary !== null &&
            summary.favoriteTools.length === 0 &&
            summary.recentTools.length === 0 && (
              <p className="small text-secondary mb-0">{t('dashboard.tools.empty')}</p>
            )}
          {summary !== null && summary.favoriteTools.length > 0 && (
            <>
              <h3 className="small fw-semibold mb-1">{t('dashboard.tools.favourites')}</h3>
              <ul className="list-inline small">
                {summary.favoriteTools.map((id) => (
                  <li key={id} className="list-inline-item">
                    {tool(id)}
                  </li>
                ))}
              </ul>
            </>
          )}
          {summary !== null && summary.recentTools.length > 0 && (
            <>
              <h3 className="small fw-semibold mb-1">{t('dashboard.tools.recent')}</h3>
              <ul className="list-inline small mb-0">
                {summary.recentTools.map((r) => (
                  <li key={r.toolId} className="list-inline-item">
                    {tool(r.toolId)}
                  </li>
                ))}
              </ul>
            </>
          )}
          {summary !== null && summary.noteCount > 0 && (
            <p className="small text-secondary mt-2 mb-0">
              {t('dashboard.notes', { count: summary.noteCount })}
            </p>
          )}
        </section>
      </div>
    </>
  );
}

function LearningProgress() {
  const t = useT();
  const completed = useProgressStore((s) => s.completedLessons);
  const practice = useProgressStore((s) => s.practice);
  const scores = Object.values(practice);
  const attempts = scores.reduce((n, s) => n + s.attempts, 0);
  const correct = scores.reduce((n, s) => n + s.correct, 0);
  return (
    <section className="panel h-100" aria-labelledby="progress-title">
      <h2 id="progress-title" className="h6">
        {t('dashboard.progress.title')}
      </h2>
      <ul className="list-unstyled mb-2">
        {SUBJECTS.map((subject) => {
          const lessons = lessonsOf(LESSONS, subject.id);
          const done = lessons.filter((l) => completed.includes(l.id)).length;
          return (
            <li key={subject.id} className="mb-2">
              <div className="d-flex small">
                <span className="me-auto">{subject.title}</span>
                <span className="text-secondary">
                  {t('dashboard.progress.of', { done, total: lessons.length })}
                </span>
              </div>
              <div
                className="progress"
                style={{ height: '6px' }}
                role="progressbar"
                aria-label={t('dashboard.progress.label', {
                  subject: subject.title,
                  done,
                  total: lessons.length,
                })}
                aria-valuemin={0}
                aria-valuemax={lessons.length}
                aria-valuenow={done}
              >
                <div
                  className="progress-bar"
                  style={{ width: `${lessons.length === 0 ? 0 : (100 * done) / lessons.length}%` }}
                />
              </div>
            </li>
          );
        })}
      </ul>
      <p className="small mb-0">
        {attempts === 0
          ? t('dashboard.progress.noPractice')
          : t('dashboard.progress.practice', { correct, attempts })}
      </p>
    </section>
  );
}

/** The dashboard (docs/01 FR-B): quick actions, recent projects, saved runs, tools and learning progress. */
export function DashboardPage() {
  const t = useT();
  const status = useAuthStore((s) => s.status);
  const user = useAuthStore((s) => s.user);
  return (
    <>
      <h1 className="h4 mb-3">
        {user !== null ? t('dashboard.welcome', { name: user.displayName }) : t('dashboard.title')}
      </h1>
      <section className="panel mb-3" aria-labelledby="actions-title">
        <h2 id="actions-title" className="h6">
          {t('dashboard.actions.title')}
        </h2>
        <div className="d-flex flex-wrap gap-2">
          {QUICK_ACTIONS.map((action) => (
            <Link key={action.to} to={action.to} className="btn btn-sm btn-outline-primary">
              <i className={`bi bi-${action.icon}`} aria-hidden="true" /> {t(action.label)}
            </Link>
          ))}
        </div>
      </section>
      <div className="row g-3">
        <div className="col-12 col-lg-6">
          {status === 'signedIn' ? (
            <RecentProjects />
          ) : (
            <section className="panel h-100" aria-labelledby="account-title">
              <h2 id="account-title" className="h6">
                {t('dashboard.account.title')}
              </h2>
              <p className="small">{t('dashboard.account.body')}</p>
              <div className="d-flex gap-2">
                <Link to="/signin" className="btn btn-sm btn-primary">
                  {t('shell.signIn')}
                </Link>
                <Link to="/register" className="btn btn-sm btn-outline-secondary">
                  {t('dashboard.account.create')}
                </Link>
              </div>
            </section>
          )}
        </div>
        <div className="col-12 col-lg-6">
          <LearningProgress />
        </div>
        {status === 'signedIn' && <Extras />}
        <div className="col-12 col-lg-6">
          <ApiStatusCard />
        </div>
      </div>
    </>
  );
}

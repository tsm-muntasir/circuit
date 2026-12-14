import { SUBJECTS, lessonsOf } from '@eee/content';
import type { ProjectSummary } from '@eee/schemas';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ApiStatusCard } from '../features/dashboard/ApiStatusCard';
import { LESSONS } from '../features/learning/lessons';
import { useProgressStore } from '../features/learning/store/progressStore';
import { api, errorMessage } from '../services/apiClient';
import { useAuthStore } from '../stores/authStore';

const QUICK_ACTIONS: readonly { to: string; label: string; icon: string }[] = [
  { to: '/designer', label: 'Open the designer', icon: 'diagram-3' },
  { to: '/solver', label: 'Solve a circuit', icon: 'calculator' },
  { to: '/simulation', label: 'Run a simulation', icon: 'activity' },
  { to: '/calculators', label: 'Open a calculator', icon: 'cpu' },
  { to: '/learning', label: 'Continue learning', icon: 'book' },
  { to: '/practice', label: 'Practise', icon: 'patch-question' },
];

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

function RecentProjects() {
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
          Recent projects
        </h2>
        <Link to="/projects" className="small">
          All {total > 0 ? total : ''} projects
        </Link>
      </div>
      {error !== null && <p className="small text-danger mb-0">{error}</p>}
      {projects === null && error === null && <p className="small text-secondary mb-0">Loading…</p>}
      {projects !== null && projects.length === 0 && (
        <p className="small text-secondary mb-0">
          No projects yet. Draw a circuit in the <Link to="/designer">designer</Link> and save it to
          your account.
        </p>
      )}
      {projects !== null && projects.length > 0 && (
        <ul className="list-unstyled mb-0">
          {projects.map((p) => (
            <li key={p.id} className="d-flex gap-2 py-1">
              <Link to={`/designer?project=${p.id}`} className="me-auto text-truncate">
                {p.name}
              </Link>
              <span className="small text-secondary">
                {dateFormat.format(new Date(p.updatedAt))}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function LearningProgress() {
  const completed = useProgressStore((s) => s.completedLessons);
  const practice = useProgressStore((s) => s.practice);
  const scores = Object.values(practice);
  const attempts = scores.reduce((n, s) => n + s.attempts, 0);
  const correct = scores.reduce((n, s) => n + s.correct, 0);
  return (
    <section className="panel h-100" aria-labelledby="progress-title">
      <h2 id="progress-title" className="h6">
        Learning progress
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
                  {done} of {lessons.length}
                </span>
              </div>
              <div
                className="progress"
                style={{ height: '6px' }}
                role="progressbar"
                aria-label={`${subject.title}: ${done} of ${lessons.length} lessons read`}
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
          ? 'No practice problems tried yet.'
          : `Practice: ${correct} of ${attempts} problems right the first time.`}
      </p>
    </section>
  );
}

/** The dashboard (docs/01 FR-B): quick actions, recent projects and learning progress. */
export function DashboardPage() {
  const status = useAuthStore((s) => s.status);
  const user = useAuthStore((s) => s.user);
  return (
    <>
      <h1 className="h4 mb-3">
        {user !== null ? `Welcome back, ${user.displayName}` : 'Dashboard'}
      </h1>
      <section className="panel mb-3" aria-labelledby="actions-title">
        <h2 id="actions-title" className="h6">
          Quick actions
        </h2>
        <div className="d-flex flex-wrap gap-2">
          {QUICK_ACTIONS.map((action) => (
            <Link key={action.label} to={action.to} className="btn btn-sm btn-outline-primary">
              <i className={`bi bi-${action.icon}`} aria-hidden="true" /> {action.label}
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
                Your account
              </h2>
              <p className="small">
                Everything works without an account, and your circuit and progress are kept in this
                browser. Sign in to save projects with versions and folders, and to keep your
                progress on every device.
              </p>
              <div className="d-flex gap-2">
                <Link to="/signin" className="btn btn-sm btn-primary">
                  Sign in
                </Link>
                <Link to="/register" className="btn btn-sm btn-outline-secondary">
                  Create an account
                </Link>
              </div>
            </section>
          )}
        </div>
        <div className="col-12 col-lg-6">
          <LearningProgress />
        </div>
        <div className="col-12 col-lg-6">
          <ApiStatusCard />
        </div>
      </div>
    </>
  );
}

import { SUBJECTS, neighbours } from '@eee/content';
import { Link, useParams } from 'react-router';
import { NotFoundPage } from '../../../pages/NotFoundPage';
import { NotesPanel } from '../../notes/NotesPanel';
import { LESSONS } from '../lessons';
import { useProgressStore } from '../store/progressStore';
import { LessonBody } from './LessonBody';

/** One lesson, with a table of contents, the way to mark it read, and the next lesson. */
export function LessonPage() {
  const { id = '' } = useParams();
  const lesson = LESSONS.find((l) => l.id === id);
  const completed = useProgressStore((s) => s.completedLessons.includes(id));
  const toggle = useProgressStore((s) => s.toggleLesson);
  if (lesson === undefined) return <NotFoundPage />;
  const subject = SUBJECTS.find((s) => s.id === lesson.subject);
  const { previous, next } = neighbours(LESSONS, lesson.id);

  return (
    <>
      <nav aria-label="Breadcrumb" className="small mb-2">
        <Link to="/learning">Learning Center</Link> / {subject?.title}
      </nav>
      <h1 className="h4">{lesson.title}</h1>
      <p className="text-secondary">
        {lesson.summary}{' '}
        <span className="small">
          ({lesson.minutes} min, {lesson.level})
        </span>
      </p>
      <div className="row g-3">
        <div className="col-12 col-lg-3 order-lg-2">
          <nav className="panel" aria-label="On this page">
            <h2 className="h6">On this page</h2>
            <ul className="list-unstyled small mb-0">
              {lesson.toc.map((entry) => (
                <li key={entry.id} style={{ paddingLeft: `${(entry.level - 2) * 0.75}rem` }}>
                  <a href={`#${entry.id}`}>{entry.title}</a>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <div className="col-12 col-lg-9 order-lg-1">
          <article className="panel">
            <LessonBody blocks={lesson.body} />
            <hr />
            <div className="d-flex flex-wrap align-items-center gap-2">
              <button
                type="button"
                className={`btn btn-sm ${completed ? 'btn-success' : 'btn-outline-success'}`}
                aria-pressed={completed}
                onClick={() => toggle(lesson.id)}
              >
                <i
                  className={`bi bi-${completed ? 'check-circle-fill' : 'check-circle'}`}
                  aria-hidden="true"
                />{' '}
                {completed ? 'Marked as read' : 'Mark as read'}
              </button>
              <span className="ms-auto d-flex gap-3">
                {previous !== undefined && (
                  <Link to={`/learning/${previous.id}`}>← {previous.title}</Link>
                )}
                {next !== undefined && <Link to={`/learning/${next.id}`}>{next.title} →</Link>}
              </span>
            </div>
          </article>
          <NotesPanel scope={{ lessonSlug: lesson.id }} />
        </div>
      </div>
    </>
  );
}

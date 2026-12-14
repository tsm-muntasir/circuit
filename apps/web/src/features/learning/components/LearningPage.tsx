import { SUBJECTS, lessonsOf } from '@eee/content';
import { Link } from 'react-router';
import { LESSONS } from '../lessons';
import { useProgressStore } from '../store/progressStore';

/** The subjects, with their lessons and how many the student has read. */
export function LearningPage() {
  const completed = useProgressStore((s) => s.completedLessons);
  return (
    <>
      <h1 className="h4">Learning Center</h1>
      <p className="text-secondary">
        Short lessons with worked examples that the solver works out, so the numbers are always
        right. Each ends with a way to practise.
      </p>
      <div className="row g-3">
        {SUBJECTS.map((subject) => {
          const lessons = lessonsOf(LESSONS, subject.id);
          const done = lessons.filter((l) => completed.includes(l.id)).length;
          return (
            <div className="col-12 col-xl-6" key={subject.id}>
              <section className="panel h-100" aria-labelledby={`subject-${subject.id}`}>
                <h2 id={`subject-${subject.id}`} className="h6">
                  {subject.title}
                </h2>
                <p className="small text-secondary">{subject.summary}</p>
                <div
                  className="progress mb-2"
                  role="progressbar"
                  aria-label={`${subject.title} progress`}
                  aria-valuemin={0}
                  aria-valuemax={lessons.length}
                  aria-valuenow={done}
                >
                  <div
                    className="progress-bar"
                    style={{
                      width: `${lessons.length === 0 ? 0 : (100 * done) / lessons.length}%`,
                    }}
                  />
                </div>
                <p className="small mb-2">
                  {done} of {lessons.length} lessons read
                </p>
                <ol className="list-unstyled mb-0">
                  {lessons.map((lesson) => (
                    <li key={lesson.id} className="mb-1">
                      <Link to={`/learning/${lesson.id}`}>{lesson.title}</Link>{' '}
                      {completed.includes(lesson.id) && (
                        <i className="bi bi-check-circle-fill text-success" aria-label="Read" />
                      )}
                      <span className="small text-secondary">
                        {' '}
                        · {lesson.minutes} min · {lesson.level}
                      </span>
                    </li>
                  ))}
                </ol>
              </section>
            </div>
          );
        })}
      </div>
    </>
  );
}

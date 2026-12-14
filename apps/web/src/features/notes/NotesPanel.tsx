import type { Note } from '@eee/schemas';
import { useEffect, useId, useState } from 'react';
import type { FormEvent } from 'react';
import { useT, useTranslator } from '../../i18n';
import { api, errorMessage } from '../../services/apiClient';
import { useAuthStore } from '../../stores/authStore';

/** Where a note belongs: a lesson, or a project. */
export type NoteScope = { lessonSlug: string } | { projectId: string };

/** The notes a signed-in user keeps on a lesson or a project: write, edit and delete them. */
export function NotesPanel({ scope }: { scope: NoteScope }) {
  const t = useT();
  const { date } = useTranslator();
  const baseId = useId();
  const status = useAuthStore((s) => s.status);
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Note | 'new' | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [titleError, setTitleError] = useState<string | null>(null);
  const key = 'lessonSlug' in scope ? `l:${scope.lessonSlug}` : `p:${scope.projectId}`;

  useEffect(() => {
    if (status !== 'signedIn') return undefined;
    let current = true;
    setNotes(null);
    setError(null);
    api
      .listNotes(scope)
      .then((list) => current && setNotes(list))
      .catch(() => current && setError(t('notes.loadFailed')));
    return () => {
      current = false;
    };
  }, [key, status]); // eslint-disable-line react-hooks/exhaustive-deps

  if (status !== 'signedIn') {
    return (
      <section className="panel mt-3" aria-labelledby={`${baseId}-title`}>
        <h2 id={`${baseId}-title`} className="h6">
          {t('notes.title')}
        </h2>
        <p className="small text-secondary mb-0">{t('notes.signedOut')}</p>
      </section>
    );
  }

  const start = (note: Note | 'new'): void => {
    setEditing(note);
    setTitle(note === 'new' ? '' : note.title);
    setBody(note === 'new' ? '' : note.body);
    setTitleError(null);
  };

  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (title.trim() === '') {
      setTitleError(t('notes.needTitle'));
      return;
    }
    try {
      const saved =
        editing === 'new' || editing === null
          ? await api.createNote({ title: title.trim(), body, ...scope })
          : await api.updateNote(editing.id, { title: title.trim(), body });
      setNotes((current) => [saved, ...(current ?? []).filter((n) => n.id !== saved.id)]);
      setEditing(null);
      setError(null);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  const remove = async (note: Note): Promise<void> => {
    if (!window.confirm(t('notes.deleteConfirm'))) return;
    try {
      await api.deleteNote(note.id);
      setNotes((current) => (current ?? []).filter((n) => n.id !== note.id));
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  return (
    <section className="panel mt-3" aria-labelledby={`${baseId}-title`}>
      <div className="d-flex align-items-center mb-2">
        <h2 id={`${baseId}-title`} className="h6 mb-0 me-auto">
          {t('notes.title')}
        </h2>
        {editing === null && (
          <button
            type="button"
            className="btn btn-sm btn-outline-primary"
            onClick={() => start('new')}
          >
            {t('notes.new')}
          </button>
        )}
      </div>
      {error !== null && (
        <div className="alert alert-danger py-1 small" role="alert">
          {error}
        </div>
      )}
      {editing !== null && (
        <form onSubmit={(event) => void save(event)} noValidate className="mb-3">
          <label className="form-label small" htmlFor={`${baseId}-t`}>
            {t('notes.titleLabel')}
          </label>
          <input
            id={`${baseId}-t`}
            className={`form-control form-control-sm${titleError !== null ? ' is-invalid' : ''}`}
            value={title}
            maxLength={120}
            aria-invalid={titleError !== null}
            aria-describedby={titleError !== null ? `${baseId}-te` : undefined}
            onChange={(event) => {
              setTitle(event.target.value);
              setTitleError(null);
            }}
          />
          {titleError !== null && (
            <div id={`${baseId}-te`} className="invalid-feedback d-block">
              {titleError}
            </div>
          )}
          <label className="form-label small mt-2" htmlFor={`${baseId}-b`}>
            {t('notes.bodyLabel')}
          </label>
          <textarea
            id={`${baseId}-b`}
            className="form-control form-control-sm"
            rows={4}
            value={body}
            maxLength={20000}
            onChange={(event) => setBody(event.target.value)}
          />
          <div className="d-flex gap-2 mt-2">
            <button type="submit" className="btn btn-sm btn-primary">
              {t('notes.save')}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary"
              onClick={() => setEditing(null)}
            >
              {t('notes.cancel')}
            </button>
          </div>
        </form>
      )}
      {notes !== null && notes.length === 0 && editing === null && (
        <p className="small text-secondary mb-0">{t('notes.empty')}</p>
      )}
      <ul className="list-unstyled mb-0">
        {(notes ?? []).map((note) => (
          <li key={note.id} className="border-top py-2">
            <div className="d-flex align-items-baseline gap-2">
              <h3 className="h6 mb-0 me-auto">{note.title}</h3>
              <span className="small text-secondary">
                {t('notes.updated', { when: date(note.updatedAt) })}
              </span>
            </div>
            {note.body !== '' && (
              <p className="small mb-1" style={{ whiteSpace: 'pre-wrap' }}>
                {note.body}
              </p>
            )}
            <div className="d-flex gap-2">
              <button type="button" className="btn btn-sm btn-link p-0" onClick={() => start(note)}>
                {t('notes.edit')}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-link text-danger p-0"
                onClick={() => void remove(note)}
              >
                {t('notes.delete')}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

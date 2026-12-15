import type { Folder, ProjectPage, ProjectSummary, VersionSummary } from '@eee/schemas';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTextPrompt } from '../../../components/common/TextPrompt';
import { useT, useTranslator } from '../../../i18n';
import type { MessageKey } from '../../../i18n';
import { api, errorMessage } from '../../../services/apiClient';
import { downloadText, safeFileName } from '../../designer/services/documentStorage';
import { versionPrompt } from '../prompts';
import './projects.css';

/** Which projects the list shows. */
type View =
  | { kind: 'all' }
  | { kind: 'root' }
  | { kind: 'folder'; id: string }
  | { kind: 'favourites' }
  | { kind: 'trash' };

const PAGE_SIZE = 20;

const DATE_FORMAT: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' };

/** Folders in tree order, each with its depth, for an indented list. */
export function folderTree(folders: readonly Folder[]): { folder: Folder; depth: number }[] {
  const children = new Map<string | null, Folder[]>();
  for (const f of folders) children.set(f.parentId, [...(children.get(f.parentId) ?? []), f]);
  const out: { folder: Folder; depth: number }[] = [];
  const walk = (parent: string | null, depth: number): void => {
    for (const f of [...(children.get(parent) ?? [])].sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      out.push({ folder: f, depth });
      walk(f.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

function viewLabel(view: View, folders: readonly Folder[], t: (key: MessageKey) => string): string {
  switch (view.kind) {
    case 'all':
      return t('projects.view.all');
    case 'root':
      return t('projects.view.root');
    case 'favourites':
      return t('projects.view.favourites');
    case 'trash':
      return t('projects.view.trash');
    case 'folder':
      return folders.find((f) => f.id === view.id)?.name ?? t('projects.view.folder');
  }
}

/** My Projects (docs/06 section 6): folders, search, favourites, the trash, versions, import and export. */
export function ProjectsPage() {
  const t = useT();
  const { date } = useTranslator();
  const baseId = useId();
  const navigate = useNavigate();
  const fileInput = useRef<HTMLInputElement>(null);
  const [view, setView] = useState<View>({ kind: 'all' });
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'updatedAt' | 'name'>('updatedAt');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ProjectPage | null>(null);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [versionsOf, setVersionsOf] = useState<ProjectSummary | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [ask, promptDialog] = useTextPrompt();
  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      api
        .listProjects({
          ...(view.kind === 'folder' && { folderId: view.id }),
          ...(view.kind === 'root' && { folderId: 'root' }),
          ...(view.kind === 'favourites' && { favorite: true }),
          ...(view.kind === 'trash' && { trashed: true }),
          q: query.trim(),
          sort,
          page,
          pageSize: PAGE_SIZE,
        })
        .then((result) => {
          setData(result);
          setError(null);
        })
        .catch((caught: unknown) => setError(errorMessage(caught)));
    }, 200);
    return () => window.clearTimeout(timer);
  }, [view, query, sort, page, reloadKey]);

  useEffect(() => {
    api
      .listFolders()
      .then(setFolders)
      .catch((caught: unknown) => setError(errorMessage(caught)));
  }, [reloadKey]);

  const tree = useMemo(() => folderTree(folders), [folders]);

  /** Run an action, then show its result and reload the list. */
  const act = async (action: () => Promise<unknown>, done?: string): Promise<void> => {
    setNotice(null);
    try {
      await action();
      if (done !== undefined) setNotice(done);
      setError(null);
      reload();
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  const choose = (next: View): void => {
    setView(next);
    setPage(1);
    setVersionsOf(null);
  };

  const newProject = async (): Promise<void> => {
    const name = await ask({
      title: t('projects.new.title'),
      label: t('projects.new.label'),
      initial: t('projects.new.initial'),
      submitLabel: t('projects.create'),
      maxLength: 120,
    });
    if (name === null) return;
    void act(async () => {
      const created = await api.createProject({
        name,
        folderId: view.kind === 'folder' ? view.id : null,
      });
      void navigate(`/designer?project=${created.id}`);
    });
  };

  const newFolder = async (): Promise<void> => {
    const name = await ask({
      title: t('projects.folder.new'),
      label: t('projects.folder.name'),
      submitLabel: t('projects.create'),
      maxLength: 80,
    });
    if (name === null) return;
    void act(
      () => api.createFolder(name, view.kind === 'folder' ? view.id : null),
      t('projects.folder.created', { name }),
    );
  };

  const importFile = async (file: File | undefined): Promise<void> => {
    if (file === undefined) return;
    if (file.size > 2 * 1024 * 1024) {
      setError(t('projects.import.tooBig'));
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      setError(t('projects.import.notJson'));
      return;
    }
    await act(() => api.importProject(parsed), t('projects.import.done', { name: file.name }));
  };

  const download = async (project: ProjectSummary): Promise<void> => {
    await act(async () => {
      const file = await api.exportProject(project.id);
      downloadText(
        `${safeFileName(project.name)}.eee.json`,
        JSON.stringify(file, null, 2),
        'application/json',
      );
    });
  };

  const currentFolder = view.kind === 'folder' ? folders.find((f) => f.id === view.id) : undefined;
  const trash = view.kind === 'trash';
  const pages = data === null ? 1 : Math.max(1, Math.ceil(data.total / PAGE_SIZE));

  return (
    <>
      <div className="d-flex flex-wrap align-items-center gap-2 mb-3">
        <h1 className="h4 mb-0 me-auto">{t('nav.projects')}</h1>
        <button type="button" className="btn btn-sm btn-primary" onClick={() => void newProject()}>
          <i className="bi bi-plus-lg" aria-hidden="true" /> {t('projects.new.title')}
        </button>
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary"
          onClick={() => fileInput.current?.click()}
        >
          <i className="bi bi-upload" aria-hidden="true" /> {t('projects.import.button')}
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          className="d-none"
          aria-label={t('projects.import.label')}
          onChange={(event) => {
            void importFile(event.target.files?.[0]);
            event.target.value = '';
          }}
        />
      </div>

      {error !== null && (
        <div className="alert alert-danger py-2 small" role="alert">
          {error}
        </div>
      )}
      {notice !== null && (
        <div className="alert alert-success py-2 small" role="status">
          {notice}
        </div>
      )}

      <div className="row g-3">
        <div className="col-12 col-md-3">
          <nav className="panel" aria-label={t('projects.folders')}>
            <ul className="list-unstyled projects__folders mb-2">
              {(
                [
                  [{ kind: 'all' }, 'projects.view.all', 'collection'],
                  [{ kind: 'root' }, 'projects.view.root', 'file-earmark'],
                  [{ kind: 'favourites' }, 'projects.view.favourites', 'star'],
                ] as const
              ).map(([target, label, icon]) => (
                <li key={label}>
                  <button
                    type="button"
                    className={`btn btn-sm btn-link projects__folder${view.kind === target.kind ? ' is-active' : ''}`}
                    aria-current={view.kind === target.kind}
                    onClick={() => choose(target)}
                  >
                    <i className={`bi bi-${icon}`} aria-hidden="true" /> {t(label)}
                  </button>
                </li>
              ))}
              {tree.map(({ folder, depth }) => (
                <li key={folder.id} style={{ paddingLeft: `${depth * 0.9}rem` }}>
                  <button
                    type="button"
                    className={`btn btn-sm btn-link projects__folder${view.kind === 'folder' && view.id === folder.id ? ' is-active' : ''}`}
                    aria-current={view.kind === 'folder' && view.id === folder.id}
                    onClick={() => choose({ kind: 'folder', id: folder.id })}
                  >
                    <i className="bi bi-folder" aria-hidden="true" /> {folder.name}
                  </button>
                </li>
              ))}
              <li>
                <button
                  type="button"
                  className={`btn btn-sm btn-link projects__folder${trash ? ' is-active' : ''}`}
                  aria-current={trash}
                  onClick={() => choose({ kind: 'trash' })}
                >
                  <i className="bi bi-trash" aria-hidden="true" /> {t('projects.view.trash')}
                </button>
              </li>
            </ul>
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary w-100 mb-1"
              onClick={newFolder}
            >
              <i className="bi bi-folder-plus" aria-hidden="true" />{' '}
              {currentFolder === undefined
                ? t('projects.folder.new')
                : t('projects.folder.newInside')}
            </button>
            {currentFolder !== undefined && (
              <div className="d-flex gap-1">
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary flex-fill"
                  onClick={() => {
                    void ask({
                      title: t('projects.folder.rename'),
                      label: t('projects.folder.name'),
                      initial: currentFolder.name,
                      submitLabel: t('projects.rename'),
                      maxLength: 80,
                    }).then((name) => {
                      if (name !== null && name !== currentFolder.name)
                        void act(() => api.updateFolder(currentFolder.id, { name }));
                    });
                  }}
                >
                  {t('projects.rename')}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-danger flex-fill"
                  onClick={() => {
                    if (
                      !window.confirm(
                        t('projects.folder.deleteConfirm', { name: currentFolder.name }),
                      )
                    )
                      return;
                    void act(
                      () => api.deleteFolder(currentFolder.id),
                      t('projects.folder.deleted'),
                    ).then(() => choose({ kind: 'all' }));
                  }}
                >
                  {t('projects.delete')}
                </button>
              </div>
            )}
          </nav>
        </div>

        <div className="col-12 col-md-9">
          <section className="panel" aria-labelledby={`${baseId}-title`}>
            <div className="d-flex flex-wrap align-items-end gap-2 mb-2">
              <h2 id={`${baseId}-title`} className="h6 mb-0 me-auto">
                {viewLabel(view, folders, t)}
                {data !== null && <span className="text-secondary fw-normal"> · {data.total}</span>}
              </h2>
              <div>
                <label className="visually-hidden" htmlFor={`${baseId}-search`}>
                  {t('projects.search')}
                </label>
                <input
                  id={`${baseId}-search`}
                  type="search"
                  className="form-control form-control-sm"
                  placeholder={t('projects.searchPlaceholder')}
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setPage(1);
                  }}
                />
              </div>
              <div>
                <label className="visually-hidden" htmlFor={`${baseId}-sort`}>
                  {t('projects.sort')}
                </label>
                <select
                  id={`${baseId}-sort`}
                  className="form-select form-select-sm"
                  value={sort}
                  onChange={(event) => setSort(event.target.value as 'updatedAt' | 'name')}
                >
                  <option value="updatedAt">{t('projects.lastChanged')}</option>
                  <option value="name">{t('projects.name')}</option>
                </select>
              </div>
            </div>

            {trash && <p className="small text-secondary">{t('projects.trashNote')}</p>}

            {data === null && error === null && (
              <p className="text-secondary small" role="status">
                {t('shell.loading')}
              </p>
            )}
            {data !== null && data.data.length === 0 && (
              <p className="text-secondary small" role="status">
                {query.trim() !== ''
                  ? t('projects.noMatch', { query: query.trim() })
                  : trash
                    ? t('projects.trashEmpty')
                    : t('projects.empty')}
              </p>
            )}
            {data !== null && data.data.length > 0 && (
              <table className="table table-sm align-middle projects__table">
                <caption className="visually-hidden">{t('projects.caption')}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t('projects.name')}</th>
                    <th scope="col" className="d-none d-lg-table-cell">
                      {t('projects.parts')}
                    </th>
                    <th scope="col" className="d-none d-sm-table-cell">
                      {trash ? t('projects.deleted') : t('projects.lastChanged')}
                    </th>
                    <th scope="col">
                      <span className="visually-hidden">{t('projects.actions')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.data.map((project) => (
                    <tr key={project.id}>
                      <td>
                        {trash ? (
                          project.name
                        ) : (
                          <Link to={`/designer?project=${project.id}`}>{project.name}</Link>
                        )}
                        {project.isFavorite && (
                          <i
                            className="bi bi-star-fill text-warning ms-1"
                            aria-label={t('projects.favourite')}
                          />
                        )}
                        {project.description !== null && (
                          <div className="small text-secondary text-truncate">
                            {project.description}
                          </div>
                        )}
                      </td>
                      <td className="d-none d-lg-table-cell">{project.componentCount}</td>
                      <td className="d-none d-sm-table-cell small">
                        {date(
                          trash && project.deletedAt !== null
                            ? project.deletedAt
                            : project.updatedAt,
                          DATE_FORMAT,
                        )}
                      </td>
                      <td className="text-end">
                        {trash ? (
                          <div className="btn-group btn-group-sm">
                            <button
                              type="button"
                              className="btn btn-outline-secondary"
                              onClick={() =>
                                void act(
                                  () => api.restoreProject(project.id),
                                  t('projects.restored', { name: project.name }),
                                )
                              }
                            >
                              {t('projects.restore')}
                            </button>
                            <button
                              type="button"
                              className="btn btn-outline-danger"
                              onClick={() => {
                                if (
                                  window.confirm(
                                    t('projects.deleteForeverConfirm', { name: project.name }),
                                  )
                                ) {
                                  void act(
                                    () => api.deleteProjectForever(project.id),
                                    t('projects.deletedForever', { name: project.name }),
                                  );
                                }
                              }}
                            >
                              {t('projects.deleteForever')}
                            </button>
                          </div>
                        ) : (
                          <ProjectActions
                            project={project}
                            folders={tree}
                            onRename={(name) =>
                              void act(() => api.updateProject(project.id, { name }))
                            }
                            onFavourite={() =>
                              void act(() =>
                                api.updateProject(project.id, { isFavorite: !project.isFavorite }),
                              )
                            }
                            onMove={(folderId) =>
                              void act(
                                () => api.updateProject(project.id, { folderId }),
                                t('projects.moved'),
                              )
                            }
                            onDuplicate={() =>
                              void act(
                                () => api.duplicateProject(project.id),
                                t('projects.copied', { name: project.name }),
                              )
                            }
                            onDownload={() => void download(project)}
                            onVersions={() => setVersionsOf(project)}
                            onTrash={() =>
                              void act(
                                () => api.trashProject(project.id),
                                t('projects.trashed', { name: project.name }),
                              )
                            }
                          />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {pages > 1 && (
              <nav className="d-flex align-items-center gap-2" aria-label={t('projects.pages')}>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  {t('projects.previous')}
                </button>
                <span className="small">{t('projects.pageOf', { page, pages })}</span>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary"
                  disabled={page >= pages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  {t('projects.next')}
                </button>
              </nav>
            )}
          </section>
          {versionsOf !== null && (
            <VersionsPanel
              project={versionsOf}
              onClose={() => setVersionsOf(null)}
              onRestored={reload}
            />
          )}
        </div>
      </div>
      {promptDialog}
    </>
  );
}

interface ProjectActionsProps {
  project: ProjectSummary;
  folders: { folder: Folder; depth: number }[];
  onRename: (name: string) => void;
  onFavourite: () => void;
  onMove: (folderId: string | null) => void;
  onDuplicate: () => void;
  onDownload: () => void;
  onVersions: () => void;
  onTrash: () => void;
}

function ProjectActions(props: ProjectActionsProps) {
  const t = useT();
  const [ask, promptDialog] = useTextPrompt();
  const { project } = props;
  const id = useId();
  return (
    <div className="d-flex justify-content-end gap-1 flex-wrap">
      <button
        type="button"
        className="btn btn-sm btn-outline-secondary"
        aria-label={
          project.isFavorite
            ? t('projects.favourite.remove', { name: project.name })
            : t('projects.favourite.add', { name: project.name })
        }
        aria-pressed={project.isFavorite}
        onClick={props.onFavourite}
      >
        <i className={`bi bi-star${project.isFavorite ? '-fill' : ''}`} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="btn btn-sm btn-outline-secondary"
        onClick={() => {
          void ask({
            title: t('projects.renameProject'),
            label: t('projects.new.label'),
            initial: project.name,
            submitLabel: t('projects.rename'),
            maxLength: 120,
          }).then((name) => {
            if (name !== null && name !== project.name) props.onRename(name);
          });
        }}
      >
        {t('projects.rename')}
      </button>
      <label className="visually-hidden" htmlFor={`${id}-move`}>
        {t('projects.moveLabel', { name: project.name })}
      </label>
      <select
        id={`${id}-move`}
        className="form-select form-select-sm projects__move"
        value={project.folderId ?? ''}
        onChange={(event) => props.onMove(event.target.value === '' ? null : event.target.value)}
      >
        <option value="">{t('projects.noFolder')}</option>
        {props.folders.map(({ folder, depth }) => (
          <option key={folder.id} value={folder.id}>
            {'\u00a0\u00a0'.repeat(depth) + folder.name}
          </option>
        ))}
      </select>
      <button type="button" className="btn btn-sm btn-outline-secondary" onClick={props.onVersions}>
        {t('projects.versions')}
      </button>
      <button
        type="button"
        className="btn btn-sm btn-outline-secondary"
        onClick={props.onDuplicate}
      >
        {t('projects.duplicate')}
      </button>
      <button
        type="button"
        className="btn btn-sm btn-outline-secondary"
        aria-label={t('projects.download', { name: project.name })}
        onClick={props.onDownload}
      >
        <i className="bi bi-download" aria-hidden="true" />
      </button>
      <button
        type="button"
        className="btn btn-sm btn-outline-danger"
        aria-label={t('projects.trash', { name: project.name })}
        onClick={props.onTrash}
      >
        <i className="bi bi-trash" aria-hidden="true" />
      </button>
      {promptDialog}
    </div>
  );
}

/** The versions of one project, with a way to keep a new one and to restore an old one. */
function VersionsPanel({
  project,
  onClose,
  onRestored,
}: {
  project: ProjectSummary;
  onClose: () => void;
  onRestored: () => void;
}) {
  const t = useT();
  const { date } = useTranslator();
  const [versions, setVersions] = useState<VersionSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [key, setKey] = useState(0);
  const [ask, promptDialog] = useTextPrompt();

  useEffect(() => {
    api
      .listVersions(project.id)
      .then(setVersions)
      .catch((caught: unknown) => setError(errorMessage(caught)));
  }, [project.id, key]);

  const run = async (action: () => Promise<unknown>, done: string): Promise<void> => {
    try {
      await action();
      setNotice(done);
      setError(null);
      setKey((k) => k + 1);
      onRestored();
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  return (
    <section
      className="panel mt-3"
      aria-label={t('projects.versionsRegion', { name: project.name })}
    >
      <div className="d-flex align-items-center gap-2 mb-2">
        <h2 className="h6 mb-0 me-auto">{t('projects.versionsOf', { name: project.name })}</h2>
        <button
          type="button"
          className="btn btn-sm btn-outline-primary"
          onClick={() => {
            void ask(versionPrompt(t)).then((label) => {
              if (label !== null)
                void run(
                  () => api.createVersion(project.id, label),
                  t('designer.project.versionKept'),
                );
            });
          }}
        >
          {t('projects.keepNow')}
        </button>
        <button
          type="button"
          className="btn-close"
          aria-label={t('projects.closeVersions')}
          onClick={onClose}
        />
      </div>
      {error !== null && (
        <div className="alert alert-danger py-1 small" role="alert">
          {error}
        </div>
      )}
      {notice !== null && (
        <div className="alert alert-success py-1 small" role="status">
          {notice}
        </div>
      )}
      {versions === null && error === null && (
        <p className="small text-secondary">{t('shell.loading')}</p>
      )}
      {versions !== null && versions.length === 0 && (
        <p className="small text-secondary mb-0">{t('projects.noVersions')}</p>
      )}
      {versions !== null && versions.length > 0 && (
        <ol className="list-unstyled mb-0">
          {versions.map((version) => (
            <li key={version.id} className="d-flex align-items-center gap-2 py-1 border-bottom">
              <span className="mono small">#{version.number}</span>
              <span className="small me-auto">
                {version.label ?? <span className="text-secondary">{t('projects.noName')}</span>}{' '}
                <span className="text-secondary">
                  ·{' '}
                  {t(
                    version.kind === 'manual'
                      ? 'projects.kind.manual'
                      : version.kind === 'auto'
                        ? 'projects.kind.auto'
                        : 'projects.kind.restore',
                  )}{' '}
                  · {date(version.createdAt, DATE_FORMAT)}
                </span>
              </span>
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                onClick={() => {
                  if (
                    window.confirm(t('projects.restoreVersionConfirm', { number: version.number }))
                  ) {
                    void run(
                      () => api.restoreVersion(project.id, version.id),
                      t('projects.versionRestored', { number: version.number }),
                    );
                  }
                }}
              >
                {t('projects.restore')}
              </button>
            </li>
          ))}
        </ol>
      )}
      {promptDialog}
    </section>
  );
}

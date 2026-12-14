import type { Folder, ProjectPage, ProjectSummary, VersionSummary } from '@eee/schemas';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTextPrompt } from '../../../components/common/TextPrompt';
import { api, errorMessage } from '../../../services/apiClient';
import { downloadText, safeFileName } from '../../designer/services/documentStorage';
import { VERSION_PROMPT } from '../prompts';
import './projects.css';

/** Which projects the list shows. */
type View =
  | { kind: 'all' }
  | { kind: 'root' }
  | { kind: 'folder'; id: string }
  | { kind: 'favourites' }
  | { kind: 'trash' };

const PAGE_SIZE = 20;

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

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

function viewLabel(view: View, folders: readonly Folder[]): string {
  switch (view.kind) {
    case 'all':
      return 'All projects';
    case 'root':
      return 'Not in a folder';
    case 'favourites':
      return 'Favourites';
    case 'trash':
      return 'Trash';
    case 'folder':
      return folders.find((f) => f.id === view.id)?.name ?? 'Folder';
  }
}

/** My Projects (docs/06 section 6): folders, search, favourites, the trash, versions, import and export. */
export function ProjectsPage() {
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
      title: 'New project',
      label: 'Project name',
      initial: 'Untitled circuit',
      submitLabel: 'Create',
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
      title: 'New folder',
      label: 'Folder name',
      submitLabel: 'Create',
      maxLength: 80,
    });
    if (name === null) return;
    void act(
      () => api.createFolder(name, view.kind === 'folder' ? view.id : null),
      `Folder “${name}” created.`,
    );
  };

  const importFile = async (file: File | undefined): Promise<void> => {
    if (file === undefined) return;
    if (file.size > 2 * 1024 * 1024) {
      setError('That file is larger than 2 MB, which is more than any circuit needs.');
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      setError('That file is not a circuit file: it is not valid JSON.');
      return;
    }
    await act(() => api.importProject(parsed), `“${file.name}” imported.`);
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
        <h1 className="h4 mb-0 me-auto">My Projects</h1>
        <button type="button" className="btn btn-sm btn-primary" onClick={() => void newProject()}>
          <i className="bi bi-plus-lg" aria-hidden="true" /> New project
        </button>
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary"
          onClick={() => fileInput.current?.click()}
        >
          <i className="bi bi-upload" aria-hidden="true" /> Import file
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          className="d-none"
          aria-label="Circuit file to import"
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
          <nav className="panel" aria-label="Folders">
            <ul className="list-unstyled projects__folders mb-2">
              {(
                [
                  [{ kind: 'all' }, 'All projects', 'collection'],
                  [{ kind: 'root' }, 'Not in a folder', 'file-earmark'],
                  [{ kind: 'favourites' }, 'Favourites', 'star'],
                ] as const
              ).map(([target, label, icon]) => (
                <li key={label}>
                  <button
                    type="button"
                    className={`btn btn-sm btn-link projects__folder${view.kind === target.kind ? ' is-active' : ''}`}
                    aria-current={view.kind === target.kind}
                    onClick={() => choose(target)}
                  >
                    <i className={`bi bi-${icon}`} aria-hidden="true" /> {label}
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
                  <i className="bi bi-trash" aria-hidden="true" /> Trash
                </button>
              </li>
            </ul>
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary w-100 mb-1"
              onClick={newFolder}
            >
              <i className="bi bi-folder-plus" aria-hidden="true" />{' '}
              {currentFolder === undefined ? 'New folder' : 'New folder inside'}
            </button>
            {currentFolder !== undefined && (
              <div className="d-flex gap-1">
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary flex-fill"
                  onClick={() => {
                    void ask({
                      title: 'Rename folder',
                      label: 'Folder name',
                      initial: currentFolder.name,
                      submitLabel: 'Rename',
                      maxLength: 80,
                    }).then((name) => {
                      if (name !== null && name !== currentFolder.name)
                        void act(() => api.updateFolder(currentFolder.id, { name }));
                    });
                  }}
                >
                  Rename
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-danger flex-fill"
                  onClick={() => {
                    if (
                      !window.confirm(
                        `Delete the folder “${currentFolder.name}” and the folders inside it? The projects in them move to “Not in a folder”.`,
                      )
                    )
                      return;
                    void act(
                      () => api.deleteFolder(currentFolder.id),
                      'Folder deleted. Its projects are now outside any folder.',
                    ).then(() => choose({ kind: 'all' }));
                  }}
                >
                  Delete
                </button>
              </div>
            )}
          </nav>
        </div>

        <div className="col-12 col-md-9">
          <section className="panel" aria-labelledby={`${baseId}-title`}>
            <div className="d-flex flex-wrap align-items-end gap-2 mb-2">
              <h2 id={`${baseId}-title`} className="h6 mb-0 me-auto">
                {viewLabel(view, folders)}
                {data !== null && <span className="text-secondary fw-normal"> · {data.total}</span>}
              </h2>
              <div>
                <label className="visually-hidden" htmlFor={`${baseId}-search`}>
                  Search projects
                </label>
                <input
                  id={`${baseId}-search`}
                  type="search"
                  className="form-control form-control-sm"
                  placeholder="Search by name"
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setPage(1);
                  }}
                />
              </div>
              <div>
                <label className="visually-hidden" htmlFor={`${baseId}-sort`}>
                  Sort by
                </label>
                <select
                  id={`${baseId}-sort`}
                  className="form-select form-select-sm"
                  value={sort}
                  onChange={(event) => setSort(event.target.value as 'updatedAt' | 'name')}
                >
                  <option value="updatedAt">Last changed</option>
                  <option value="name">Name</option>
                </select>
              </div>
            </div>

            {trash && (
              <p className="small text-secondary">
                Projects in the trash do not count toward your limit. Restore one to use it again.
              </p>
            )}

            {data === null && error === null && (
              <p className="text-secondary small" role="status">
                Loading…
              </p>
            )}
            {data !== null && data.data.length === 0 && (
              <p className="text-secondary small" role="status">
                {query.trim() !== ''
                  ? `No project matches “${query.trim()}”.`
                  : trash
                    ? 'The trash is empty.'
                    : 'No projects here yet. Create one, or save a circuit from the designer.'}
              </p>
            )}
            {data !== null && data.data.length > 0 && (
              <table className="table table-sm align-middle projects__table">
                <caption className="visually-hidden">Projects</caption>
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    <th scope="col" className="d-none d-lg-table-cell">
                      Parts
                    </th>
                    <th scope="col" className="d-none d-sm-table-cell">
                      {trash ? 'Deleted' : 'Last changed'}
                    </th>
                    <th scope="col">
                      <span className="visually-hidden">Actions</span>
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
                          <i className="bi bi-star-fill text-warning ms-1" aria-label="Favourite" />
                        )}
                        {project.description !== null && (
                          <div className="small text-secondary text-truncate">
                            {project.description}
                          </div>
                        )}
                      </td>
                      <td className="d-none d-lg-table-cell">{project.componentCount}</td>
                      <td className="d-none d-sm-table-cell small">
                        {dateFormat.format(
                          new Date(
                            trash && project.deletedAt !== null
                              ? project.deletedAt
                              : project.updatedAt,
                          ),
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
                                  `“${project.name}” restored.`,
                                )
                              }
                            >
                              Restore
                            </button>
                            <button
                              type="button"
                              className="btn btn-outline-danger"
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `Delete “${project.name}” for good, with all its versions? This cannot be undone.`,
                                  )
                                ) {
                                  void act(
                                    () => api.deleteProjectForever(project.id),
                                    `“${project.name}” deleted for good.`,
                                  );
                                }
                              }}
                            >
                              Delete for good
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
                              void act(() => api.updateProject(project.id, { folderId }), 'Moved.')
                            }
                            onDuplicate={() =>
                              void act(
                                () => api.duplicateProject(project.id),
                                `A copy of “${project.name}” was made.`,
                              )
                            }
                            onDownload={() => void download(project)}
                            onVersions={() => setVersionsOf(project)}
                            onTrash={() =>
                              void act(
                                () => api.trashProject(project.id),
                                `“${project.name}” moved to the trash.`,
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
              <nav className="d-flex align-items-center gap-2" aria-label="Pages">
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Previous
                </button>
                <span className="small">
                  Page {page} of {pages}
                </span>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary"
                  disabled={page >= pages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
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
            ? `Remove ${project.name} from favourites`
            : `Add ${project.name} to favourites`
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
            title: 'Rename project',
            label: 'Project name',
            initial: project.name,
            submitLabel: 'Rename',
            maxLength: 120,
          }).then((name) => {
            if (name !== null && name !== project.name) props.onRename(name);
          });
        }}
      >
        Rename
      </button>
      <label className="visually-hidden" htmlFor={`${id}-move`}>
        Move {project.name} to a folder
      </label>
      <select
        id={`${id}-move`}
        className="form-select form-select-sm projects__move"
        value={project.folderId ?? ''}
        onChange={(event) => props.onMove(event.target.value === '' ? null : event.target.value)}
      >
        <option value="">No folder</option>
        {props.folders.map(({ folder, depth }) => (
          <option key={folder.id} value={folder.id}>
            {`${'\u00a0\u00a0'.repeat(depth)}${folder.name}`}
          </option>
        ))}
      </select>
      <button type="button" className="btn btn-sm btn-outline-secondary" onClick={props.onVersions}>
        Versions
      </button>
      <button
        type="button"
        className="btn btn-sm btn-outline-secondary"
        onClick={props.onDuplicate}
      >
        Duplicate
      </button>
      <button
        type="button"
        className="btn btn-sm btn-outline-secondary"
        aria-label={`Download ${project.name}`}
        onClick={props.onDownload}
      >
        <i className="bi bi-download" aria-hidden="true" />
      </button>
      <button
        type="button"
        className="btn btn-sm btn-outline-danger"
        aria-label={`Move ${project.name} to the trash`}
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
    <section className="panel mt-3" aria-label={`Versions of ${project.name}`}>
      <div className="d-flex align-items-center gap-2 mb-2">
        <h2 className="h6 mb-0 me-auto">Versions of “{project.name}”</h2>
        <button
          type="button"
          className="btn btn-sm btn-outline-primary"
          onClick={() => {
            void ask(VERSION_PROMPT).then((label) => {
              if (label !== null)
                void run(() => api.createVersion(project.id, label), 'Version kept.');
            });
          }}
        >
          Keep a version now
        </button>
        <button type="button" className="btn-close" aria-label="Close versions" onClick={onClose} />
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
      {versions === null && error === null && <p className="small text-secondary">Loading…</p>}
      {versions !== null && versions.length === 0 && (
        <p className="small text-secondary mb-0">
          No versions yet. A version keeps the project as it is now, so you can go back to it.
        </p>
      )}
      {versions !== null && versions.length > 0 && (
        <ol className="list-unstyled mb-0">
          {versions.map((version) => (
            <li key={version.id} className="d-flex align-items-center gap-2 py-1 border-bottom">
              <span className="mono small">#{version.number}</span>
              <span className="small me-auto">
                {version.label ?? <span className="text-secondary">No name</span>}{' '}
                <span className="text-secondary">
                  ·{' '}
                  {version.kind === 'manual'
                    ? 'kept by you'
                    : version.kind === 'auto'
                      ? 'kept automatically'
                      : 'a restore'}{' '}
                  · {dateFormat.format(new Date(version.createdAt))}
                </span>
              </span>
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                onClick={() => {
                  if (
                    window.confirm(
                      `Restore version ${version.number}? The project as it is now is kept as a version first, so nothing is lost.`,
                    )
                  ) {
                    void run(
                      () => api.restoreVersion(project.id, version.id),
                      `Version ${version.number} restored.`,
                    );
                  }
                }}
              >
                Restore
              </button>
            </li>
          ))}
        </ol>
      )}
      {promptDialog}
    </section>
  );
}

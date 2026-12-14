import { createVoltageDividerDocument, currentDocument } from '@eee/circuit-engine';
import type { Folder, ProjectDetail, ProjectSummary, User } from '@eee/schemas';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../../services/apiClient';
import { useAuthStore } from '../../../stores/authStore';
import { useDesignerStore } from '../../designer/store/designerStore';
import { useCloudProjectStore } from '../store/cloudProjectStore';
import { ProjectBanner, useDesignerProject } from './DesignerProject';
import { ProjectsPage, folderTree } from './ProjectsPage';

const user: User = {
  id: 'u1',
  email: 'ann@example.com',
  displayName: 'Ann',
  role: 'student',
  institution: null,
  theme: 'system',
  symbolStandard: 'ANSI',
  emailVerified: true,
  createdAt: '2026-01-01T00:00:00.000Z',
};

const summary = (
  id: string,
  name: string,
  extra: Partial<ProjectSummary> = {},
): ProjectSummary => ({
  id,
  name,
  description: null,
  folderId: null,
  isFavorite: false,
  draftRevision: 1,
  componentCount: 3,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-02-01T10:00:00.000Z',
  deletedAt: null,
  ...extra,
});
const folder = (id: string, name: string, parentId: string | null = null): Folder => ({
  id,
  name,
  parentId,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});
const page = (data: ProjectSummary[]) => ({ data, page: 1, pageSize: 20, total: data.length });

beforeEach(() => {
  useAuthStore.setState({ status: 'signedIn', user });
  useCloudProjectStore.getState().close();
});
afterEach(() => {
  vi.restoreAllMocks();
});

function renderProjects() {
  return render(
    <MemoryRouter initialEntries={['/projects']}>
      <Routes>
        <Route path="/projects" element={<ProjectsPage />} />
        <Route path="/designer" element={<p>Designer</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('folderTree', () => {
  it('orders folders as a tree, by name, with depths', () => {
    const tree = folderTree([
      folder('b', 'Beta'),
      folder('a', 'Alpha'),
      folder('c', 'Child', 'b'),
      folder('d', 'Deep', 'c'),
    ]);
    expect(tree.map(({ folder: f, depth }) => `${depth}:${f.name}`)).toEqual([
      '0:Alpha',
      '0:Beta',
      '1:Child',
      '2:Deep',
    ]);
  });
});

describe('My Projects', () => {
  it('lists the projects with links into the designer, and the folders', async () => {
    vi.spyOn(api, 'listProjects').mockResolvedValue(
      page([summary('p1', 'Divider', { isFavorite: true }), summary('p2', 'Filter')]),
    );
    vi.spyOn(api, 'listFolders').mockResolvedValue([folder('f1', 'Lab work')]);
    renderProjects();
    expect(await screen.findByRole('link', { name: 'Divider' })).toHaveAttribute(
      'href',
      '/designer?project=p1',
    );
    expect(screen.getByRole('link', { name: 'Filter' })).toBeInTheDocument();
    expect(screen.getByLabelText('Favourite')).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Folders' });
    expect(within(nav).getByRole('button', { name: /Lab work/ })).toBeInTheDocument();
  });

  it('asks the server for the folder, favourites or trash that is chosen', async () => {
    const list = vi.spyOn(api, 'listProjects').mockResolvedValue(page([]));
    vi.spyOn(api, 'listFolders').mockResolvedValue([folder('f1', 'Lab work')]);
    renderProjects();
    await screen.findByText(/No projects here yet/);
    fireEvent.click(screen.getByRole('button', { name: /Lab work/ }));
    await waitFor(() =>
      expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ folderId: 'f1' })),
    );
    fireEvent.click(screen.getByRole('button', { name: /Favourites/ }));
    await waitFor(() =>
      expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ favorite: true })),
    );
    fireEvent.click(screen.getByRole('button', { name: /Trash/ }));
    await waitFor(() =>
      expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ trashed: true })),
    );
    expect(await screen.findByText('The trash is empty.')).toBeInTheDocument();
  });

  it('moves a project to the trash and reloads the list', async () => {
    const list = vi.spyOn(api, 'listProjects').mockResolvedValue(page([summary('p1', 'Divider')]));
    vi.spyOn(api, 'listFolders').mockResolvedValue([]);
    const trash = vi.spyOn(api, 'trashProject').mockResolvedValue(undefined);
    renderProjects();
    fireEvent.click(await screen.findByRole('button', { name: 'Move Divider to the trash' }));
    await waitFor(() => expect(trash).toHaveBeenCalledWith('p1'));
    expect(await screen.findByText('“Divider” moved to the trash.')).toBeInTheDocument();
    await waitFor(() => expect(list.mock.calls.length).toBeGreaterThanOrEqual(2));
  });

  it('restores from the trash, and deletes for good only after asking', async () => {
    vi.spyOn(api, 'listProjects').mockResolvedValue(
      page([summary('p1', 'Old', { deletedAt: '2026-02-02T00:00:00.000Z' })]),
    );
    vi.spyOn(api, 'listFolders').mockResolvedValue([]);
    const restore = vi.spyOn(api, 'restoreProject').mockResolvedValue(summary('p1', 'Old'));
    const purge = vi.spyOn(api, 'deleteProjectForever').mockResolvedValue(undefined);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderProjects();
    fireEvent.click(screen.getByRole('button', { name: /Trash/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete for good' }));
    expect(confirm).toHaveBeenCalled();
    expect(purge).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(restore).toHaveBeenCalledWith('p1'));
  });

  it('creates a project and opens it in the designer', async () => {
    vi.spyOn(api, 'listProjects').mockResolvedValue(page([]));
    vi.spyOn(api, 'listFolders').mockResolvedValue([]);
    const create = vi
      .spyOn(api, 'createProject')
      .mockResolvedValue({ ...summary('p9', 'Bridge'), draft: createVoltageDividerDocument().doc });
    renderProjects();
    fireEvent.click(screen.getByRole('button', { name: /New project/ }));
    const dialog = await screen.findByRole('dialog', { name: 'New project' });
    const field = within(dialog).getByLabelText('Project name');
    expect(field).toHaveValue('Untitled circuit');
    fireEvent.change(field, { target: { value: '  Bridge ' } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    });
    expect(create).toHaveBeenCalledWith({ name: 'Bridge', folderId: null });
    expect(await screen.findByText('Designer')).toBeInTheDocument();
  });

  it('shows the versions of a project and restores one after asking', async () => {
    vi.spyOn(api, 'listProjects').mockResolvedValue(page([summary('p1', 'Divider')]));
    vi.spyOn(api, 'listFolders').mockResolvedValue([]);
    vi.spyOn(api, 'listVersions').mockResolvedValue([
      {
        id: 'v1',
        number: 1,
        label: 'First try',
        kind: 'manual',
        createdAt: '2026-02-01T00:00:00.000Z',
      },
    ]);
    const restore = vi.spyOn(api, 'restoreVersion').mockResolvedValue({
      ...summary('p1', 'Divider'),
      draft: createVoltageDividerDocument().doc,
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderProjects();
    fireEvent.click(await screen.findByRole('button', { name: 'Versions' }));
    const panel = await screen.findByRole('region', { name: 'Versions of Divider' });
    expect(within(panel).getByText('First try')).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(restore).toHaveBeenCalledWith('p1', 'v1'));
    expect(await within(panel).findByText('Version 1 restored.')).toBeInTheDocument();
  });

  it('refuses to import a file that is not JSON, without sending it', async () => {
    vi.spyOn(api, 'listProjects').mockResolvedValue(page([]));
    vi.spyOn(api, 'listFolders').mockResolvedValue([]);
    const importProject = vi.spyOn(api, 'importProject');
    renderProjects();
    const input = screen.getByLabelText('Circuit file to import');
    await act(async () => {
      fireEvent.change(input, {
        target: { files: [new File(['not json'], 'x.json', { type: 'application/json' })] },
      });
    });
    expect(await screen.findByText(/not valid JSON/)).toBeInTheDocument();
    expect(importProject).not.toHaveBeenCalled();
  });
});

function DesignerProbe() {
  const { mode, problem } = useDesignerProject();
  return (
    <>
      <p data-testid="mode">{mode}</p>
      <ProjectBanner mode={mode} problem={problem} />
    </>
  );
}

const detail = (draft = createVoltageDividerDocument().doc): ProjectDetail => ({
  ...summary('11111111-1111-4111-8111-111111111111', 'Divider'),
  draft,
});

describe('opening a project in the designer', () => {
  it('loads the draft into the designer and starts saving to the account', async () => {
    const get = vi.spyOn(api, 'getProject').mockResolvedValue(detail());
    render(
      <MemoryRouter initialEntries={['/designer?project=11111111-1111-4111-8111-111111111111']}>
        <DesignerProbe />
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByTestId('mode')).toHaveTextContent('cloud'));
    expect(get).toHaveBeenCalled();
    expect(useCloudProjectStore.getState().project?.name).toBe('Divider');
    expect(
      Object.keys(currentDocument(useDesignerStore.getState().session).components).length,
    ).toBeGreaterThan(0);
    expect(useCloudProjectStore.getState().status).toBe('saved');
  });

  it('explains when the project cannot be opened', async () => {
    vi.spyOn(api, 'getProject').mockRejectedValue(new Error('nope'));
    render(
      <MemoryRouter initialEntries={['/designer?project=11111111-1111-4111-8111-111111111111']}>
        <DesignerProbe />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('This project could not be opened.');
    expect(screen.getByTestId('mode')).toHaveTextContent('unavailable');
  });

  it('asks a signed-out visitor to sign in', () => {
    useAuthStore.setState({ status: 'signedOut', user: null });
    render(
      <MemoryRouter initialEntries={['/designer?project=11111111-1111-4111-8111-111111111111']}>
        <DesignerProbe />
      </MemoryRouter>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Sign in to open this project.');
  });

  it('offers the three ways out of a save conflict', async () => {
    useCloudProjectStore.getState().open(detail());
    useCloudProjectStore.setState({ status: 'conflict', conflictRevision: 4 });
    const keepMine = vi
      .spyOn(useCloudProjectStore.getState(), 'keepMine')
      .mockResolvedValue(undefined);
    render(
      <MemoryRouter>
        <ProjectBanner mode="cloud" problem={null} />
      </MemoryRouter>,
    );
    const banner = screen.getByRole('alert');
    expect(banner).toHaveTextContent('This project was changed somewhere else');
    expect(
      within(banner).getByRole('button', { name: 'Load the saved version' }),
    ).toBeInTheDocument();
    expect(within(banner).getByRole('button', { name: 'Save mine as a copy' })).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(within(banner).getByRole('button', { name: 'Keep my version' }));
    });
    expect(keepMine).toHaveBeenCalled();
  });
});

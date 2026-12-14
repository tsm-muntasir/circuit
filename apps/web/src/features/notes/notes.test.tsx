import type { Note } from '@eee/schemas';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../services/apiClient';
import { useAuthStore } from '../../stores/authStore';
import { NotesPanel } from './NotesPanel';

const note = (id: string, title: string, body = 'Body'): Note => ({
  id,
  projectId: null,
  lessonSlug: 'thevenin',
  title,
  body,
  createdAt: '2026-03-01T10:00:00.000Z',
  updatedAt: '2026-03-01T10:00:00.000Z',
});

beforeEach(() => {
  useAuthStore.setState({
    status: 'signedIn',
    user: {
      id: 'u1',
      email: 'a@b.co',
      displayName: 'A',
      role: 'student',
      institution: null,
      theme: 'system',
      symbolStandard: 'ANSI',
      emailVerified: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('notes on a lesson', () => {
  const scope = { lessonSlug: 'thevenin' };

  it('asks a signed-out visitor to sign in, and does not call the server', () => {
    useAuthStore.setState({ status: 'signedOut', user: null });
    const list = vi.spyOn(api, 'listNotes');
    render(<NotesPanel scope={scope} />);
    expect(screen.getByText('Sign in to keep notes.')).toBeInTheDocument();
    expect(list).not.toHaveBeenCalled();
  });

  it('lists the notes for the lesson, or says there are none', async () => {
    const list = vi.spyOn(api, 'listNotes').mockResolvedValue([note('n1', 'Remember Rth')]);
    const { unmount } = render(<NotesPanel scope={scope} />);
    expect(await screen.findByText('Remember Rth')).toBeInTheDocument();
    expect(list).toHaveBeenCalledWith(scope);
    unmount();
    vi.spyOn(api, 'listNotes').mockResolvedValue([]);
    render(<NotesPanel scope={scope} />);
    expect(await screen.findByText('No notes yet.')).toBeInTheDocument();
  });

  it('writes a note, checking the title first, and shows it at the top', async () => {
    vi.spyOn(api, 'listNotes').mockResolvedValue([note('n1', 'Older')]);
    const create = vi.spyOn(api, 'createNote').mockResolvedValue(note('n2', 'Fresh'));
    render(<NotesPanel scope={scope} />);
    await screen.findByText('Older');
    fireEvent.click(screen.getByRole('button', { name: 'New note' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    expect(screen.getByText('Enter a title.')).toBeInTheDocument();
    expect(create).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: '  Fresh  ' } });
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'Details' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    await waitFor(() =>
      expect(create).toHaveBeenCalledWith({
        title: 'Fresh',
        body: 'Details',
        lessonSlug: 'thevenin',
      }),
    );
    const headings = await screen.findAllByRole('heading', { level: 3 });
    expect(headings.map((h) => h.textContent)).toEqual(['Fresh', 'Older']);
    expect(screen.queryByLabelText('Title')).not.toBeInTheDocument();
  });

  it('edits a note in place', async () => {
    vi.spyOn(api, 'listNotes').mockResolvedValue([note('n1', 'Old title', 'Old body')]);
    const update = vi
      .spyOn(api, 'updateNote')
      .mockResolvedValue(note('n1', 'New title', 'New body'));
    render(<NotesPanel scope={scope} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    expect(screen.getByLabelText('Title')).toHaveValue('Old title');
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'New title' } });
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'New body' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith('n1', { title: 'New title', body: 'New body' }),
    );
    expect(await screen.findByText('New title')).toBeInTheDocument();
    expect(screen.queryByText('Old title')).not.toBeInTheDocument();
  });

  it('deletes only after asking', async () => {
    vi.spyOn(api, 'listNotes').mockResolvedValue([note('n1', 'Doomed')]);
    const remove = vi.spyOn(api, 'deleteNote').mockResolvedValue(undefined);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<NotesPanel scope={scope} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    expect(remove).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith('n1'));
    await waitFor(() => expect(screen.queryByText('Doomed')).not.toBeInTheDocument());
  });

  it('cancels a half-written note, and shows a load failure', async () => {
    vi.spyOn(api, 'listNotes').mockRejectedValue(new Error('offline'));
    render(<NotesPanel scope={scope} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded');
    fireEvent.click(screen.getByRole('button', { name: 'New note' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('Title')).not.toBeInTheDocument();
  });

  it('keeps notes of a project apart from notes of a lesson', async () => {
    const list = vi.spyOn(api, 'listNotes').mockResolvedValue([]);
    render(<NotesPanel scope={{ projectId: 'p1' }} />);
    await waitFor(() => expect(list).toHaveBeenCalledWith({ projectId: 'p1' }));
    fireEvent.click(await screen.findByRole('button', { name: 'New note' }));
    const create = vi
      .spyOn(api, 'createNote')
      .mockResolvedValue({ ...note('n3', 'On project'), projectId: 'p1', lessonSlug: null });
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'On project' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    await waitFor(() =>
      expect(create).toHaveBeenCalledWith({ title: 'On project', body: '', projectId: 'p1' }),
    );
    expect(within(await screen.findByRole('list')).getByText('On project')).toBeInTheDocument();
  });
});

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../services/apiClient';
import { useAuthStore } from '../../stores/authStore';
import { FavoriteStar } from './FavoriteStar';
import { useFavoritesStore } from './favoritesStore';

const signIn = (): void =>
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

beforeEach(() => {
  useAuthStore.setState({ status: 'signedOut', user: null });
  useFavoritesStore.getState().clear();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('favourites store', () => {
  it('loads the user’s favourites, and clears them on sign-out', async () => {
    vi.spyOn(api, 'favorites').mockResolvedValue({ tools: ['calc.ohm'], components: ['resistor'] });
    await useFavoritesStore.getState().load();
    expect(useFavoritesStore.getState()).toMatchObject({
      tools: ['calc.ohm'],
      components: ['resistor'],
      loaded: true,
    });
    useFavoritesStore.getState().clear();
    expect(useFavoritesStore.getState()).toMatchObject({
      tools: [],
      components: [],
      loaded: false,
    });
  });

  it('flips at once and sends the change', async () => {
    const set = vi.spyOn(api, 'setFavoriteTool').mockResolvedValue(undefined);
    const pending = useFavoritesStore.getState().toggleTool('calc.rc');
    expect(useFavoritesStore.getState().tools).toEqual(['calc.rc']);
    await pending;
    expect(set).toHaveBeenCalledWith('calc.rc', true);
    await useFavoritesStore.getState().toggleTool('calc.rc');
    expect(set).toHaveBeenLastCalledWith('calc.rc', false);
    expect(useFavoritesStore.getState().tools).toEqual([]);
  });

  it('puts the star back when the server refuses, and says so', async () => {
    vi.spyOn(api, 'setFavoriteComponent').mockRejectedValue(new Error('offline'));
    await useFavoritesStore.getState().toggleComponent('resistor');
    expect(useFavoritesStore.getState().components).toEqual([]);
    expect(useFavoritesStore.getState().failed).toBe(true);
  });

  it('keeps the lists sorted', async () => {
    vi.spyOn(api, 'setFavoriteTool').mockResolvedValue(undefined);
    await useFavoritesStore.getState().toggleTool('calc.z');
    await useFavoritesStore.getState().toggleTool('calc.a');
    expect(useFavoritesStore.getState().tools).toEqual(['calc.a', 'calc.z']);
  });

  it('survives a failed load', async () => {
    vi.spyOn(api, 'favorites').mockRejectedValue(new Error('offline'));
    await useFavoritesStore.getState().load();
    expect(useFavoritesStore.getState().loaded).toBe(true);
    expect(useFavoritesStore.getState().tools).toEqual([]);
  });
});

describe('favourite star', () => {
  it('is not shown to someone who is signed out', () => {
    render(<FavoriteStar kind="tool" id="calc.ohm" name="Ohm’s law" />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('says what it will do, flips, and says what it will do next', async () => {
    signIn();
    const set = vi.spyOn(api, 'setFavoriteTool').mockResolvedValue(undefined);
    render(<FavoriteStar kind="tool" id="calc.ohm" name="Ohm’s law" />);
    const star = screen.getByRole('button', { name: 'Add Ohm’s law to your favourites' });
    expect(star).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(star);
    expect(
      await screen.findByRole('button', { name: 'Remove Ohm’s law from your favourites' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(set).toHaveBeenCalledWith('calc.ohm', true));
  });

  it('works for components too', async () => {
    signIn();
    const set = vi.spyOn(api, 'setFavoriteComponent').mockResolvedValue(undefined);
    render(<FavoriteStar kind="component" id="resistor" name="Resistor" />);
    fireEvent.click(screen.getByRole('button', { name: 'Add Resistor to your favourites' }));
    await waitFor(() => expect(set).toHaveBeenCalledWith('resistor', true));
  });
});

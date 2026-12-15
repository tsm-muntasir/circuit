import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, NetworkError, api } from '../../../services/apiClient';
import { newBench, useBenchStore } from './benchStore';
import { keepMine, loadTheirs, saveNow, saveToAccount } from './sync';

const state = () => useBenchStore.getState();

beforeEach(() => {
  state().load(newBench('Account bench'), { id: 's1', revision: 1 });
});
afterEach(() => {
  vi.restoreAllMocks();
  state().load(newBench('x'), null);
});

describe('saving to the account', () => {
  it('sends the revision it last saw, and takes the new one', async () => {
    const save = vi
      .spyOn(api, 'saveLabDocument')
      .mockResolvedValue({ revision: 2, savedAt: 'now' });
    state().edit({ type: 'add', objectType: 'resistor', x: 0, y: 0 });
    await saveNow();
    expect(save).toHaveBeenCalledWith('s1', 1, state().history.present);
    expect(state().session).toEqual({ id: 's1', revision: 2 });
    expect(state().accountStatus).toBe('saved');
  });

  it('stays pending when something was edited while the save was on its way', async () => {
    vi.spyOn(api, 'saveLabDocument').mockImplementation(async () => {
      state().edit({ type: 'add', objectType: 'led', x: 5, y: 5 });
      return { revision: 2, savedAt: 'now' };
    });
    state().edit({ type: 'add', objectType: 'resistor', x: 0, y: 0 });
    await saveNow();
    expect(state().accountStatus).toBe('pending');
    expect(state().session?.revision).toBe(2);
  });

  it('is a conflict when the server has a newer revision, and nothing is overwritten', async () => {
    vi.spyOn(api, 'saveLabDocument').mockRejectedValue(
      new ApiError(409, undefined, { code: 'REVISION_CONFLICT', currentRevision: 4 }),
    );
    await saveNow();
    expect(state().accountStatus).toBe('conflict');
    expect(state().conflictRevision).toBe(4);
    expect(state().session?.revision).toBe(1);
  });

  it('is offline when the server cannot be reached, and an error for anything else', async () => {
    vi.spyOn(api, 'saveLabDocument').mockRejectedValueOnce(new NetworkError());
    await saveNow();
    expect(state().accountStatus).toBe('offline');
    vi.spyOn(api, 'saveLabDocument').mockRejectedValueOnce(new ApiError(500));
    await saveNow();
    expect(state().accountStatus).toBe('error');
  });

  it('does nothing for a bench that is not in an account', async () => {
    state().load(newBench('Local'), null);
    const save = vi.spyOn(api, 'saveLabDocument');
    await saveNow();
    expect(save).not.toHaveBeenCalled();
  });

  it('keeps my version by saving over the revision the server has', async () => {
    state().setAccountStatus('conflict', 4);
    const save = vi
      .spyOn(api, 'saveLabDocument')
      .mockResolvedValue({ revision: 5, savedAt: 'now' });
    await keepMine();
    expect(save).toHaveBeenCalledWith('s1', 4, state().history.present);
    expect(state().session?.revision).toBe(5);
    expect(state().accountStatus).toBe('saved');
  });

  it('takes the saved version when asked, dropping the local one', async () => {
    const theirs = newBench('Theirs');
    vi.spyOn(api, 'getLabSession').mockResolvedValue({
      id: 's1',
      name: 'Theirs',
      experimentSlug: null,
      mode: 'learning',
      status: 'in-progress',
      revision: 4,
      partCount: 0,
      createdAt: 'then',
      updatedAt: 'then',
      document: theirs,
    });
    state().setAccountStatus('conflict', 4);
    await loadTheirs();
    expect(state().history.present).toBe(theirs);
    expect(state().session).toEqual({ id: 's1', revision: 4 });
    expect(state().accountStatus).toBe('saved');
  });

  it('puts a local bench in the account as a new session', async () => {
    state().load(newBench('Local'), null);
    const create = vi.spyOn(api, 'createLabSession').mockResolvedValue({
      id: 'new1',
      name: 'Local',
      experimentSlug: null,
      mode: 'learning',
      status: 'in-progress',
      revision: 1,
      partCount: 0,
      createdAt: 'then',
      updatedAt: 'then',
      document: newBench('Local'),
    });
    expect(await saveToAccount()).toBe(true);
    expect(create).toHaveBeenCalled();
    expect(state().session).toEqual({ id: 'new1', revision: 1 });
    vi.spyOn(api, 'createLabSession').mockRejectedValue(new ApiError(500));
    state().load(newBench('Local'), null);
    expect(await saveToAccount()).toBe(false);
    expect(state().accountStatus).toBe('error');
  });
});

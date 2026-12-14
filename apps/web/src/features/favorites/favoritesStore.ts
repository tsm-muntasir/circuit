import { create } from 'zustand';
import { api } from '../../services/apiClient';

export interface FavoritesState {
  tools: string[];
  components: string[];
  loaded: boolean;
  /** Set when the last change could not be saved, so the star can say so. */
  failed: boolean;
  load: () => Promise<void>;
  clear: () => void;
  toggleTool: (toolId: string) => Promise<void>;
  toggleComponent: (componentType: string) => Promise<void>;
}

type Kind = 'tools' | 'components';

/**
 * The signed-in user's favourite calculators and components. A star flips at once and the change is sent in the
 * background; if the server refuses it, the star goes back and `failed` is set.
 */
export const useFavoritesStore = create<FavoritesState>()((set, get) => {
  const toggle = async (kind: Kind, id: string): Promise<void> => {
    const before = get()[kind];
    const on = !before.includes(id);
    const next = on ? [...before, id].sort() : before.filter((x) => x !== id);
    set(kind === 'tools' ? { tools: next, failed: false } : { components: next, failed: false });
    try {
      if (kind === 'tools') await api.setFavoriteTool(id, on);
      else await api.setFavoriteComponent(id, on);
    } catch {
      set(
        kind === 'tools' ? { tools: before, failed: true } : { components: before, failed: true },
      );
    }
  };
  return {
    tools: [],
    components: [],
    loaded: false,
    failed: false,
    load: async () => {
      try {
        const { tools, components } = await api.favorites();
        set({ tools, components, loaded: true, failed: false });
      } catch {
        set({ loaded: true });
      }
    },
    clear: () => set({ tools: [], components: [], loaded: false, failed: false }),
    toggleTool: (toolId) => toggle('tools', toolId),
    toggleComponent: (componentType) => toggle('components', componentType),
  };
});

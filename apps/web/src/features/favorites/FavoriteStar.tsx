import { useT } from '../../i18n';
import { useAuthStore } from '../../stores/authStore';
import { useFavoritesStore } from './favoritesStore';

/** A star that adds or removes a favourite calculator or component. Only a signed-in user has favourites. */
export function FavoriteStar({
  kind,
  id,
  name,
  className = '',
}: {
  kind: 'tool' | 'component';
  id: string;
  /** What the star is for, in words, for the screen reader. */
  name: string;
  className?: string;
}) {
  const t = useT();
  const signedIn = useAuthStore((s) => s.status === 'signedIn');
  const on = useFavoritesStore((s) => (kind === 'tool' ? s.tools : s.components).includes(id));
  const failed = useFavoritesStore((s) => s.failed);
  if (!signedIn) return null;
  const toggle = (): void => {
    const store = useFavoritesStore.getState();
    void (kind === 'tool' ? store.toggleTool(id) : store.toggleComponent(id));
  };
  return (
    <button
      type="button"
      className={`btn btn-sm btn-link p-0 favorite-star ${className}`}
      aria-pressed={on}
      aria-label={on ? t('fav.remove', { name }) : t('fav.add', { name })}
      title={failed ? t('fav.failed') : on ? t('fav.remove', { name }) : t('fav.add', { name })}
      onClick={toggle}
    >
      <i className={`bi bi-star${on ? '-fill' : ''}`} aria-hidden="true" />
    </button>
  );
}

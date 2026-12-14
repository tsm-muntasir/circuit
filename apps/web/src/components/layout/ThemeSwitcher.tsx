import { useT } from '../../i18n';
import type { MessageKey } from '../../i18n';
import { api } from '../../services/apiClient';
import { useAuthStore } from '../../stores/authStore';
import { useThemeStore } from '../../stores/themeStore';
import type { ThemePreference } from '../../utils/theme';

const OPTIONS: readonly { value: ThemePreference; label: MessageKey; icon: string }[] = [
  { value: 'light', label: 'theme.light', icon: 'sun' },
  { value: 'system', label: 'theme.system', icon: 'circle-half' },
  { value: 'dark', label: 'theme.dark', icon: 'moon-stars' },
];

export function ThemeSwitcher() {
  const t = useT();
  const preference = useThemeStore((state) => state.preference);
  const setPreference = useThemeStore((state) => state.setPreference);

  return (
    <div className="btn-group btn-group-sm" role="group" aria-label={t('theme.group')}>
      {OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          className={`btn btn-outline-secondary${preference === option.value ? ' active' : ''}`}
          aria-pressed={preference === option.value}
          aria-label={t(option.label)}
          title={t(option.label)}
          onClick={() => {
            setPreference(option.value);
            // Signed in, the choice is kept on the account so it follows the user to other devices.
            if (useAuthStore.getState().status === 'signedIn') {
              void api
                .updateProfile({ theme: option.value })
                .then((user) => useAuthStore.getState().setUser(user))
                .catch(() => undefined);
            }
          }}
        >
          <i className={`bi bi-${option.icon}`} aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}

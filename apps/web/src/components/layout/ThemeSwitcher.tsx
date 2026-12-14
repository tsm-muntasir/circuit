import { useThemeStore } from '../../stores/themeStore';
import type { ThemePreference } from '../../utils/theme';

const OPTIONS: readonly { value: ThemePreference; label: string; icon: string }[] = [
  { value: 'light', label: 'Light theme', icon: 'sun' },
  { value: 'system', label: 'Match system theme', icon: 'circle-half' },
  { value: 'dark', label: 'Dark theme', icon: 'moon-stars' },
];

export function ThemeSwitcher() {
  const preference = useThemeStore((state) => state.preference);
  const setPreference = useThemeStore((state) => state.setPreference);

  return (
    <div className="btn-group btn-group-sm" role="group" aria-label="Theme">
      {OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          className={`btn btn-outline-secondary${preference === option.value ? ' active' : ''}`}
          aria-pressed={preference === option.value}
          aria-label={option.label}
          title={option.label}
          onClick={() => setPreference(option.value)}
        >
          <i className={`bi bi-${option.icon}`} aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}

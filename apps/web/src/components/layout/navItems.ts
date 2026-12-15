import type { MessageKey } from '../../i18n';
import { VIRTUAL_LAB_ENABLED } from '../../features/virtual-lab/enabled';

export interface NavItem {
  path: string;
  /** The catalogue key of the section's name. */
  labelKey: MessageKey;
  /** Bootstrap Icons class suffix, used as `bi bi-<icon>`. */
  icon: string;
}

/** Sidebar order from docs/06-ui-ux-spec.md section 2. */
export const NAV_ITEMS: readonly NavItem[] = [
  { path: '/', labelKey: 'nav.dashboard', icon: 'grid-1x2' },
  { path: '/designer', labelKey: 'nav.designer', icon: 'diagram-3' },
  ...(VIRTUAL_LAB_ENABLED
    ? [{ path: '/virtual-lab', labelKey: 'nav.virtualLab' as const, icon: 'motherboard' }]
    : []),
  { path: '/solver', labelKey: 'nav.solver', icon: 'calculator' },
  { path: '/simulation', labelKey: 'nav.simulation', icon: 'activity' },
  { path: '/calculators', labelKey: 'nav.calculators', icon: 'cpu' },
  { path: '/learning', labelKey: 'nav.learning', icon: 'book' },
  { path: '/practice', labelKey: 'nav.practice', icon: 'patch-question' },
  { path: '/projects', labelKey: 'nav.projects', icon: 'folder2-open' },
  { path: '/settings', labelKey: 'nav.settings', icon: 'gear' },
];

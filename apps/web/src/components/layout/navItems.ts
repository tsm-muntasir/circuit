export interface NavItem {
  path: string;
  label: string;
  /** Bootstrap Icons class suffix, used as `bi bi-<icon>`. */
  icon: string;
}

/** Sidebar order from docs/06-ui-ux-spec.md section 2. */
export const NAV_ITEMS: readonly NavItem[] = [
  { path: '/', label: 'Dashboard', icon: 'grid-1x2' },
  {
    path: '/designer',
    label: 'Circuit Designer',
    icon: 'diagram-3',
  },
  {
    path: '/solver',
    label: 'Circuit Solver',
    icon: 'calculator',
  },
  { path: '/simulation', label: 'Simulation Lab', icon: 'activity' },
  {
    path: '/calculators',
    label: 'Engineering Calculators',
    icon: 'cpu',
  },
  { path: '/learning', label: 'Learning Center', icon: 'book' },
  {
    path: '/practice',
    label: 'Practice Problems',
    icon: 'patch-question',
  },
  {
    path: '/projects',
    label: 'My Projects',
    icon: 'folder2-open',
  },
  { path: '/settings', label: 'Settings', icon: 'gear' },
];

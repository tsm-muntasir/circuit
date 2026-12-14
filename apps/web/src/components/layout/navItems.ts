export interface NavItem {
  path: string;
  label: string;
  /** Bootstrap Icons class suffix, used as `bi bi-<icon>`. */
  icon: string;
  /** Release or phase in which the feature is built, shown on placeholder pages. */
  plannedFor: string;
}

/** Sidebar order from docs/06-ui-ux-spec.md section 2. */
export const NAV_ITEMS: readonly NavItem[] = [
  { path: '/', label: 'Dashboard', icon: 'grid-1x2', plannedFor: 'Phase 7 (available)' },
  {
    path: '/designer',
    label: 'Circuit Designer',
    icon: 'diagram-3',
    plannedFor: 'Phase 3 (available)',
  },
  {
    path: '/solver',
    label: 'Circuit Solver',
    icon: 'calculator',
    plannedFor: 'Phase 6 (available)',
  },
  { path: '/simulation', label: 'Simulation Lab', icon: 'activity', plannedFor: 'Phase 8' },
  {
    path: '/calculators',
    label: 'Engineering Calculators',
    icon: 'cpu',
    plannedFor: 'Phase 6 (available)',
  },
  { path: '/learning', label: 'Learning Center', icon: 'book', plannedFor: 'Phase 6 (available)' },
  {
    path: '/practice',
    label: 'Practice Problems',
    icon: 'patch-question',
    plannedFor: 'Phase 6 (available)',
  },
  {
    path: '/projects',
    label: 'My Projects',
    icon: 'folder2-open',
    plannedFor: 'Phase 7 (available)',
  },
  { path: '/settings', label: 'Settings', icon: 'gear', plannedFor: 'Phase 7 (available)' },
];

import { type ComponentType, type ReactElement, lazy, useState } from 'react';

/**
 * Pages that load on first visit, each in its own chunk, so the first screen does not wait for the designer,
 * the charts or the lesson library.
 *
 * A page that has already been fetched renders directly, without suspending. That matters twice: navigating
 * back to a page never flashes the loading state, and the tests (which preload every page in their setup)
 * render synchronously, exactly as they did before the split. While a page is fetched, the Suspense boundary
 * in AppShell shows a loading message.
 */
export interface LazyPage {
  (): ReactElement;
  preload: () => Promise<void>;
}

function lazyPage(load: () => Promise<ComponentType>): LazyPage {
  let loaded: ComponentType | undefined;
  const fetchOnce = (() => {
    let pending: Promise<ComponentType> | undefined;
    return () => {
      pending ??= load().then((component) => {
        loaded = component;
        return component;
      });
      return pending;
    };
  })();
  const Suspending = lazy(() => fetchOnce().then((component) => ({ default: component })));
  function Page(): ReactElement {
    // Chosen once per mount, so a page never switches component type (and remounts) while shown.
    const [Component] = useState<ComponentType>(() => loaded ?? Suspending);
    return <Component />;
  }
  const page = Page as LazyPage;
  page.preload = () => fetchOnce().then(() => undefined);
  return page;
}

export const DesignerPage = lazyPage(() =>
  import('../pages/DesignerPage').then((m) => m.DesignerPage),
);
export const VirtualLabPage = lazyPage(() =>
  import('../pages/VirtualLabPage').then((m) => m.VirtualLabPage),
);
export const ExperimentsPage = lazyPage(() =>
  import('../features/virtual-lab/experiments/ExperimentsPage').then((m) => m.ExperimentsPage),
);
export const ExperimentPage = lazyPage(() =>
  import('../features/virtual-lab/experiments/ExperimentPage').then((m) => m.ExperimentPage),
);
export const SimulationLabPage = lazyPage(() =>
  import('../features/lab/components/SimulationLabPage').then((m) => m.SimulationLabPage),
);
export const SolverPage = lazyPage(() =>
  import('../features/solver/components/SolverPage').then((m) => m.SolverPage),
);
export const LearningPage = lazyPage(() =>
  import('../features/learning/components/LearningPage').then((m) => m.LearningPage),
);
export const LessonPage = lazyPage(() =>
  import('../features/learning/components/LessonPage').then((m) => m.LessonPage),
);
export const PracticePage = lazyPage(() =>
  import('../features/practice/components/PracticePage').then((m) => m.PracticePage),
);
export const CalculatorsPage = lazyPage(() =>
  import('../features/calculators/components/CalculatorsPage').then((m) => m.CalculatorsPage),
);
export const CalculatorPage = lazyPage(() =>
  import('../features/calculators/components/CalculatorPage').then((m) => m.CalculatorPage),
);
export const ProjectsPage = lazyPage(() =>
  import('../features/projects/components/ProjectsPage').then((m) => m.ProjectsPage),
);
export const SettingsPage = lazyPage(() =>
  import('../features/auth/components/SettingsPage').then((m) => m.SettingsPage),
);

const ALL: readonly LazyPage[] = [
  DesignerPage,
  VirtualLabPage,
  ExperimentsPage,
  ExperimentPage,
  SimulationLabPage,
  SolverPage,
  LearningPage,
  LessonPage,
  PracticePage,
  CalculatorsPage,
  CalculatorPage,
  ProjectsPage,
  SettingsPage,
];

/** Fetch every page. The test setup calls this so that pages render without suspending. */
export function preloadAllPages(): Promise<void> {
  return Promise.all(ALL.map((page) => page.preload())).then(() => undefined);
}

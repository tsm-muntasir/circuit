import { Route, Routes } from 'react-router';
import { AppShell } from '../components/layout/AppShell';
import { LearningPage } from '../features/learning/components/LearningPage';
import { LessonPage } from '../features/learning/components/LessonPage';
import { PracticePage } from '../features/practice/components/PracticePage';
import { SolverPage } from '../features/solver/components/SolverPage';
import { CalculatorPage } from '../features/calculators/components/CalculatorPage';
import { CalculatorsPage } from '../features/calculators/components/CalculatorsPage';
import { DashboardPage } from '../pages/DashboardPage';
import { DesignerPage } from '../pages/DesignerPage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { PlaceholderPage } from '../pages/PlaceholderPage';

const PLACEHOLDERS: readonly { path: string; summary: string }[] = [
  {
    path: '/simulation',
    summary: 'Run DC, AC and transient simulations with animated current flow and plots.',
  },
  { path: '/projects', summary: 'Your saved circuits, folders and versions.' },
  { path: '/settings', summary: 'Theme, schematic symbol standard and display preferences.' },
];

export function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<DashboardPage />} />
        <Route path="/designer" element={<DesignerPage />} />
        <Route path="/solver" element={<SolverPage />} />
        <Route path="/learning" element={<LearningPage />} />
        <Route path="/learning/:id" element={<LessonPage />} />
        <Route path="/practice" element={<PracticePage />} />
        <Route path="/calculators" element={<CalculatorsPage />} />
        <Route path="/calculators/:id" element={<CalculatorPage />} />
        {PLACEHOLDERS.map((page) => (
          <Route
            key={page.path}
            path={page.path}
            element={<PlaceholderPage path={page.path} summary={page.summary} />}
          />
        ))}
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

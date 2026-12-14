import { Route, Routes } from 'react-router';
import { AppShell } from '../components/layout/AppShell';
import { RegisterPage, SignInPage } from '../features/auth/components/AuthPages';
import { RequireAuth } from '../features/auth/components/RequireAuth';
import { SettingsPage } from '../features/auth/components/SettingsPage';
import { ProjectsPage } from '../features/projects/components/ProjectsPage';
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
    summary:
      'DC, AC and transient analysis already run from the Analysis tab of the designer. A separate lab with animated current flow is planned.',
  },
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
        <Route path="/signin" element={<SignInPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route
          path="/projects"
          element={
            <RequireAuth>
              <ProjectsPage />
            </RequireAuth>
          }
        />
        <Route
          path="/settings"
          element={
            <RequireAuth>
              <SettingsPage />
            </RequireAuth>
          }
        />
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

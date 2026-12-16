import { Route, Routes } from 'react-router';
import { AppShell } from '../components/layout/AppShell';
import {
  ForgotPasswordPage,
  RegisterPage,
  ResetPasswordPage,
  SignInPage,
  VerifyEmailPage,
} from '../features/auth/components/AuthPages';
import { RequireAuth } from '../features/auth/components/RequireAuth';
import { VIRTUAL_LAB_ENABLED } from '../features/virtual-lab/enabled';
import { DashboardPage } from '../pages/DashboardPage';
import { NotFoundPage } from '../pages/NotFoundPage';
import {
  CalculatorPage,
  CalculatorsPage,
  DesignerPage,
  ExperimentPage,
  ExperimentsPage,
  LearningPage,
  LessonPage,
  PracticePage,
  ProjectsPage,
  SettingsPage,
  SimulationLabPage,
  SolverPage,
  VirtualLabPage,
} from './pages';

export function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<DashboardPage />} />
        <Route path="/designer" element={<DesignerPage />} />
        {VIRTUAL_LAB_ENABLED && <Route path="/virtual-lab" element={<VirtualLabPage />} />}
        {VIRTUAL_LAB_ENABLED && (
          <Route path="/virtual-lab/experiments" element={<ExperimentsPage />} />
        )}
        {VIRTUAL_LAB_ENABLED && (
          <Route path="/virtual-lab/experiments/:slug" element={<ExperimentPage />} />
        )}
        <Route path="/solver" element={<SolverPage />} />
        <Route path="/simulation" element={<SimulationLabPage />} />
        <Route path="/learning" element={<LearningPage />} />
        <Route path="/learning/:id" element={<LessonPage />} />
        <Route path="/practice" element={<PracticePage />} />
        <Route path="/calculators" element={<CalculatorsPage />} />
        <Route path="/calculators/:id" element={<CalculatorPage />} />
        <Route path="/signin" element={<SignInPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />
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
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

import { Route, Routes } from 'react-router';
import { AppShell } from '../components/layout/AppShell';
import { CalculatorPage } from '../features/calculators/components/CalculatorPage';
import { CalculatorsPage } from '../features/calculators/components/CalculatorsPage';
import { DashboardPage } from '../pages/DashboardPage';
import { DesignerPage } from '../pages/DesignerPage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { PlaceholderPage } from '../pages/PlaceholderPage';

const PLACEHOLDERS: readonly { path: string; summary: string }[] = [
  {
    path: '/solver',
    summary: 'Choose a circuit and a method or theorem and get a verified, step-by-step solution.',
  },
  {
    path: '/simulation',
    summary: 'Run DC, AC and transient simulations with animated current flow and plots.',
  },
  { path: '/learning', summary: 'Lessons with worked examples and a step-by-step learning mode.' },
  { path: '/practice', summary: 'Practice problems marked by the circuit solver.' },
  { path: '/projects', summary: 'Your saved circuits, folders and versions.' },
  { path: '/settings', summary: 'Theme, schematic symbol standard and display preferences.' },
];

export function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<DashboardPage />} />
        <Route path="/designer" element={<DesignerPage />} />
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

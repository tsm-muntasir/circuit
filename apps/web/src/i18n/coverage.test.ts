import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * NFR-16 says that user-visible text goes through the translator. This test keeps that true for the files that have
 * been moved over: it reads their source and fails if text, or a label, title or placeholder, is written in them
 * directly. The drawings of the Virtual Lab (bench/art) are left out on purpose: the markings printed on a board or an
 * instrument are part of the picture. A file is added to MIGRATED when it is moved, and never taken off, so the list only grows. The other
 * files of the app are listed in docs/15-phase-8b-completion.md, to be moved the same way.
 */
const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const MIGRATED = [
  'components/common/PageErrorBoundary.tsx',
  'components/common/TextPrompt.tsx',
  'components/layout/AppShell.tsx',
  'components/layout/Sidebar.tsx',
  'components/layout/ThemeSwitcher.tsx',
  'components/layout/TopBar.tsx',
  'features/analysis/components/AnalysisPanel.tsx',
  'features/analysis/components/BodePlot.tsx',
  'features/analysis/components/PowerPlot.tsx',
  'features/analysis/components/ResultsView.tsx',
  'features/analysis/components/TimePlot.tsx',
  'features/analysis/components/VerificationBadge.tsx',
  'features/auth/components/AuthPages.tsx',
  'features/auth/components/EmailAndSessions.tsx',
  'features/auth/components/RequireAuth.tsx',
  'features/auth/components/SettingsPage.tsx',
  'features/auth/components/VerifyEmailBanner.tsx',
  'features/designer/components/BottomPanel.tsx',
  'features/designer/components/Canvas.tsx',
  'features/designer/components/ConnectionsForm.tsx',
  'features/designer/components/Palette.tsx',
  'features/designer/components/PropertyEditor.tsx',
  'features/designer/components/SchematicLayer.tsx',
  'features/designer/components/Toolbar.tsx',
  'features/favorites/FavoriteStar.tsx',
  'features/lab/components/LabCanvas.tsx',
  'features/lab/components/LabPlots.tsx',
  'features/lab/components/LabReadout.tsx',
  'features/lab/components/SimulationLabPage.tsx',
  'features/notes/NotesPanel.tsx',
  'features/projects/components/DesignerProject.tsx',
  'features/projects/components/ProjectsPage.tsx',
  'features/runs/SaveResultButton.tsx',
  'features/runs/SavedRunsPanel.tsx',
  'features/virtual-lab/bench/BenchCanvas.tsx',
  'features/virtual-lab/bench/BoardOverlay.tsx',
  'features/virtual-lab/bench/ObjectView.tsx',
  'features/virtual-lab/bench/WireView.tsx',
  'features/virtual-lab/experiments/ExperimentPage.tsx',
  'features/virtual-lab/experiments/ExperimentPanel.tsx',
  'features/virtual-lab/experiments/ExperimentsPage.tsx',
  'features/virtual-lab/experiments/ObservationsPanel.tsx',
  'features/virtual-lab/experiments/ReportPanel.tsx',
  'features/virtual-lab/panels/AccountBar.tsx',
  'features/virtual-lab/panels/BenchSettings.tsx',
  'features/virtual-lab/panels/fields.tsx',
  'features/virtual-lab/panels/ConnectionsPanel.tsx',
  'features/virtual-lab/panels/ConsolePanel.tsx',
  'features/virtual-lab/panels/FgenControls.tsx',
  'features/virtual-lab/panels/AnalyzerScreen.tsx',
  'features/virtual-lab/panels/InstrumentPanel.tsx',
  'features/virtual-lab/panels/MeterControls.tsx',
  'features/virtual-lab/panels/ObjectsPanel.tsx',
  'features/virtual-lab/panels/PropertiesPanel.tsx',
  'features/virtual-lab/panels/ResponsePanel.tsx',
  'features/virtual-lab/panels/ScopeControls.tsx',
  'features/virtual-lab/panels/ScopeScreen.tsx',
  'features/virtual-lab/panels/SessionsPanel.tsx',
  'features/virtual-lab/panels/TimingPanel.tsx',
  'features/virtual-lab/panels/Toolbar.tsx',
  'features/virtual-lab/panels/Tray.tsx',
  'features/virtual-lab/panels/WaveformsPanel.tsx',
  'pages/DashboardPage.tsx',
  'pages/DesignerPage.tsx',
  'pages/NotFoundPage.tsx',
  'pages/VirtualLabPage.tsx',
];

const ATTRIBUTES = new Set([
  'aria-label',
  'title',
  'placeholder',
  'alt',
  'aria-description',
  'aria-placeholder',
]);
const hasWords = (text: string): boolean => /[A-Za-z]{2,}/.test(text);

/** Where text is written straight into the markup: `file:line text`. */
export function literalText(fileName: string, source: string): string[] {
  const file = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const found: string[] = [];
  const report = (node: ts.Node, text: string): void => {
    const { line } = file.getLineAndCharacterOfPosition(node.getStart(file));
    found.push(`${fileName}:${line + 1} ${text.trim().slice(0, 50)}`);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isJsxText(node) && hasWords(node.text)) report(node, node.text);
    if (ts.isJsxAttribute(node) && ATTRIBUTES.has(node.name.getText(file))) {
      const init = node.initializer;
      if (init !== undefined && ts.isStringLiteral(init) && hasWords(init.text))
        report(node, init.text);
      if (init !== undefined && ts.isJsxExpression(init) && init.expression !== undefined) {
        const e = init.expression;
        if ((ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) && hasWords(e.text))
          report(node, e.text);
        if (ts.isTemplateExpression(e)) report(node, e.getText(file));
      }
    }
    // {'text'} or {`text ${x}`} as a child of an element.
    if (ts.isJsxExpression(node) && ts.isJsxElement(node.parent)) {
      const e = node.expression;
      if (
        e !== undefined &&
        (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) &&
        hasWords(e.text)
      )
        report(node, e.text);
      if (e !== undefined && ts.isTemplateExpression(e)) report(node, e.getText(file));
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

describe('literal text finder', () => {
  const find = (code: string) => literalText('x.tsx', code);

  it('finds text written in the markup, and in labels, titles and placeholders', () => {
    expect(find('const a = <p>Hello there</p>;')).toHaveLength(1);
    expect(find('const a = <button aria-label="Close it" />;')).toHaveLength(1);
    expect(find('const a = <input placeholder={`Type ${x}`} />;')).toHaveLength(1);
    expect(find("const a = <p>{'Some words'}</p>;")).toHaveLength(1);
    expect(find('const a = <p>{`Count ${n}`}</p>;')).toHaveLength(1);
  });

  it('lets through translated text, values, symbols and class names', () => {
    expect(find('const a = <p className="small text-secondary">{t(\'x.y\')}</p>;')).toEqual([]);
    expect(find('const a = <p>{user.name}</p>;')).toEqual([]);
    expect(find("const a = <p>{s}× {' '} · </p>;")).toEqual([]);
    expect(find("const a = <button aria-label={t('a.b')} title={x} />;")).toEqual([]);
    expect(find('const a = <i className="bi bi-star" aria-hidden="true" />;')).toEqual([]);
  });
});

describe('migrated files', () => {
  for (const name of MIGRATED) {
    it(`${name} has no text written in it`, () => {
      const source = readFileSync(resolve(SRC, name), 'utf8');
      expect(literalText(name, source)).toEqual([]);
    });
  }
});

import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PageErrorBoundary } from './PageErrorBoundary';

function Broken(): never {
  throw new Error('render failed');
}

describe('PageErrorBoundary', () => {
  beforeEach(() => {
    // React logs caught render errors to the console; keep the test output clean.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows a way back instead of a blank page, and reports the error with the component stack', () => {
    const report = vi.fn();
    render(
      <PageErrorBoundary resetKey="/designer" report={report}>
        <Broken />
      </PageErrorBoundary>,
    );
    expect(
      screen.getByRole('heading', { name: 'Something went wrong on this page' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload the page' })).toBeInTheDocument();
    expect(report).toHaveBeenCalledOnce();
    const sent = report.mock.calls[0]![0] as Error;
    expect(sent.message).toBe('render failed');
    expect(sent.stack).toContain('Component stack:');
  });

  it('starts afresh when the user goes to another page', () => {
    const report = vi.fn();
    const { rerender } = render(
      <PageErrorBoundary resetKey="/designer" report={report}>
        <Broken />
      </PageErrorBoundary>,
    );
    rerender(
      <PageErrorBoundary resetKey="/learning" report={report}>
        <p>Learning Center</p>
      </PageErrorBoundary>,
    );
    expect(screen.getByText('Learning Center')).toBeInTheDocument();
  });
});

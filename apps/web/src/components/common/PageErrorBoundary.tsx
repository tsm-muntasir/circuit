import { Component, type ErrorInfo, type ReactNode } from 'react';
import { reportError } from '../../services/errorReporting';

interface Props {
  children: ReactNode;
  /** Changes when the user navigates, so a new page gets a fresh start. */
  resetKey: string;
  /** Where the error goes. Tests replace it. */
  report?: (error: Error) => void;
}

interface State {
  error: Error | null;
  resetKey: string;
}

/**
 * Catches a crash in one page so the rest of the app (navigation, the account menu) keeps working, reports it,
 * and offers a way back. Saved work is not at risk: the designer autosaves, and nothing here clears storage.
 */
export class PageErrorBoundary extends Component<Props, State> {
  override state: State = { error: null, resetKey: this.props.resetKey };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.resetKey === state.resetKey ? null : { error: null, resetKey: props.resetKey };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    const withStack = new Error(error.message);
    withStack.name = error.name;
    withStack.stack = `${error.stack ?? ''}\nComponent stack:${info.componentStack ?? ''}`;
    (this.props.report ?? reportError)(withStack);
  }

  override render(): ReactNode {
    if (this.state.error === null) return this.props.children;
    return (
      <section className="p-4" aria-labelledby="page-error-title">
        <h1 id="page-error-title" className="h4">
          Something went wrong on this page
        </h1>
        <p>
          The problem has been reported. Your circuits are saved as you work, so reloading the page
          is safe.
        </p>
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
          Reload the page
        </button>
      </section>
    );
  }
}

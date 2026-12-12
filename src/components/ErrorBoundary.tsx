/**
 * React Error Boundary component that catches unexpected render/lifecycle errors,
 * logs them to the browser console, and displays a friendly recovery card instead of a white screen.
 */
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
  scope?: 'app' | 'section';
  sectionName?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
}

/**
 * Catches runtime errors in descendant React components so a single component crash
 * never produces an unrecoverable blank screen.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: null,
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[FamCare ErrorBoundary]', error, info);
  }

  handleReload = () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  handleReset = () => {
    this.setState({ hasError: false, errorMessage: null });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isAppScope = this.props.scope === 'app';

    return (
      <div
        role="alert"
        className={
          isAppScope
            ? 'min-h-screen bg-[var(--color-surface-50,#f8faf9)] flex items-center justify-center p-6'
            : 'card p-8 text-center max-w-xl mx-auto my-8 space-y-4'
        }
      >
        <div className={isAppScope ? 'card p-8 text-center max-w-md w-full space-y-4' : 'space-y-4'}>
          <div className="w-12 h-12 rounded-2xl bg-[var(--color-danger-50,#fef2f2)] text-[var(--color-danger-700,#b91c1c)] border border-[var(--color-danger-200,#fecaca)] flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="font-display text-lg font-bold text-[var(--color-surface-900,#0f172a)]">
              Something went wrong
            </h2>
            <p className="text-xs text-[var(--color-surface-600,#475569)] leading-relaxed">
              {this.props.sectionName
                ? `We couldn't display the ${this.props.sectionName} section right now.`
                : 'An unexpected error interrupted this view.'}
            </p>
            {this.state.errorMessage && (
              <p className="text-[11px] font-mono text-[var(--color-surface-500,#64748b)] break-words">
                {this.state.errorMessage}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            {!isAppScope && (
              <button
                type="button"
                onClick={this.handleReset}
                className="btn-secondary text-xs py-2 px-4"
              >
                Try again
              </button>
            )}
            <button
              type="button"
              onClick={this.handleReload}
              className="btn-primary text-xs py-2 px-4"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reload</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}

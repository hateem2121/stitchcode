import { Component, Fragment, type ReactNode } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

interface ErrorBoundaryProps {
  children: ReactNode;
  onReset?: () => void;
  compact?: boolean;
}

interface ErrorBoundaryState {
  hasError: boolean;
  resetCount: number;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    resetCount: 0,
  };

  static getDerivedStateFromError(): Partial<ErrorBoundaryState> {
    return { hasError: true };
  }

  handleReset = () => {
    this.props.onReset?.();
    this.setState((prev) => ({
      hasError: false,
      resetCount: prev.resetCount + 1,
    }));
  };

  render() {
    if (this.state.hasError) {
      return (
        <section
          role="alert"
          aria-live="assertive"
          className={this.props.compact ? "w-full" : "mx-auto max-w-6xl px-5 py-16 sm:px-8"}
        >
          <div className="mx-auto max-w-xl overflow-hidden rounded-[14px] border-[1.5px] border-ink bg-surface shadow-brutal">
            <div className="flex h-[7px] w-full items-stretch bg-danger">
              <div className="h-full w-10 bg-ink/85" />
              <div className="ml-1 h-full w-2.5 bg-ink/40" />
              <div className="ml-1 h-full w-1.5 bg-ink/25" />
            </div>
            <div className="p-6 sm:p-8">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-[1.5px] border-ink bg-danger/15 text-danger">
                  <AlertTriangle size={18} aria-hidden="true" />
                </span>
                <div>
                  <h2 className="font-display text-[20px] font-black tracking-tight text-ink">
                    Something went wrong in the studio
                  </h2>
                  <p className="mt-1.5 text-[14px] font-medium leading-relaxed text-ink-dim">
                    An unexpected error stopped the QR studio from loading. Your saved builds are
                    safe on this device.
                  </p>
                </div>
              </div>
              <div className="mt-6 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={this.handleReset}
                  className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-full border-[1.5px] border-ink bg-accent px-5 py-2.5 text-[13px] font-extrabold uppercase tracking-[0.08em] text-accent-ink shadow-brutal-sm transition-colors hover:brightness-95"
                >
                  <RotateCcw size={14} aria-hidden="true" /> Try again
                </button>
              </div>
            </div>
          </div>
        </section>
      );
    }

    return <Fragment key={this.state.resetCount}>{this.props.children}</Fragment>;
  }
}

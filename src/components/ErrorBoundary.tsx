import { Component, Fragment, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, RefreshCw, RotateCcw } from "lucide-react";

export interface ErrorBoundaryProps {
  children: ReactNode;
  title?: string;
  description?: string;
  resetLabel?: string;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  error: Error | null;
  resetCount: number;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    error: null,
    resetCount: 0,
  };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("ErrorBoundary caught an error:", error, info.componentStack);
  }

  private handleReset = () => {
    this.props.onReset?.();
    this.setState((prev) => ({
      error: null,
      resetCount: prev.resetCount + 1,
    }));
  };

  private handleReload = () => {
    window.location.reload();
  };

  render() {
    const { error } = this.state;
    if (!error) {
      return <Fragment key={this.state.resetCount}>{this.props.children}</Fragment>;
    }

    const title = this.props.title ?? "Something went wrong in the studio";
    const description =
      this.props.description ??
      "An unexpected error stopped the QR studio from loading. Your saved builds are safe on this device.";
    const resetLabel = this.props.resetLabel ?? "Try again";

    return (
      <section
        role="alert"
        aria-live="assertive"
        className="mx-auto my-10 max-w-xl px-5"
      >
        <div className="overflow-hidden rounded-[14px] border-[1.5px] border-ink bg-surface shadow-brutal-sm">
          <div className="flex h-[7px] w-full items-stretch bg-danger">
            <div className="h-full w-10 bg-ink/85" />
            <div className="ml-1 h-full w-2.5 bg-ink/40" />
            <div className="ml-1 h-full w-1.5 bg-ink/25" />
          </div>
          <div className="p-6">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border-[1.5px] border-danger/50 bg-danger/10 text-danger">
                <AlertTriangle size={18} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2 className="font-display text-[18px] font-black tracking-tight text-ink">
                  {title}
                </h2>
                <p className="mt-1.5 text-[13px] font-medium leading-relaxed text-ink-dim">
                  {description}
                </p>
              </div>
            </div>

            {error.message && (
              <p className="mt-4 break-words rounded-[10px] border border-line bg-surface2/70 px-3.5 py-2.5 font-mono text-[11px] font-bold text-ink-dim">
                {error.message}
              </p>
            )}

            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={this.handleReset}
                className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-full border-[1.5px] border-ink bg-accent px-5 py-2.5 text-[12.5px] font-extrabold uppercase tracking-[0.08em] text-accent-ink shadow-brutal-sm transition-transform hover:scale-[1.03] active:scale-95"
              >
                <RotateCcw size={14} aria-hidden="true" /> {resetLabel}
              </button>
              <button
                type="button"
                onClick={this.handleReload}
                className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-full border-[1.5px] border-ink bg-surface px-5 py-2.5 text-[12.5px] font-extrabold uppercase tracking-[0.08em] text-ink shadow-brutal-sm transition-transform hover:scale-[1.03] active:scale-95"
              >
                <RefreshCw size={14} aria-hidden="true" /> Reload page
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }
}

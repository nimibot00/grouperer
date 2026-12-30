import { Component, type ErrorInfo, type ReactNode } from "react";

interface ErrorBoundaryProps {
  readonly children: ReactNode;
}

interface ErrorBoundaryState {
  readonly error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Grouperer crashed while rendering", error, info.componentStack);
  }

  override render(): ReactNode {
    if (this.state.error !== null) {
      return (
        <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-night-950 p-6 text-center text-parchment-50">
          <h1 className="font-display text-2xl font-bold text-lantern-300">
            The lantern flickered out
          </h1>
          <p className="max-w-md text-sm text-parchment-200">
            Something went wrong while drawing the screen. Your room is still running on the server.
          </p>
          <button
            type="button"
            className="rounded-lg bg-lantern-400 px-4 py-2 font-semibold text-night-950 hover:bg-lantern-300"
            onClick={() => window.location.reload()}
          >
            Reload Grouperer
          </button>
        </main>
      );
    }
    return this.props.children;
  }
}

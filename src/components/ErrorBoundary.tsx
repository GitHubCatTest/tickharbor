import { Component, type ErrorInfo, type ReactNode } from "react"

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  error: Error | null
}

/**
 * Last-resort application boundary. Market data websockets and chart rendering
 * should handle their own recoverable errors; this prevents an unexpected UI
 * exception from leaving traders with a blank, unusable screen.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("TickHarbor terminal crashed", error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children

    return (
      <main className="flex min-h-svh items-center justify-center bg-background p-6 text-foreground">
        <section className="w-full max-w-md rounded-lg border border-border bg-card p-6 shadow-lg" aria-labelledby="terminal-error-title">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">TickHarbor</p>
          <h1 id="terminal-error-title" className="mt-2 text-lg font-semibold">
            The terminal encountered an unexpected error
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Reload the terminal to reconnect market data and restore the workspace. Your browser-stored layouts and settings are not cleared by reloading.
          </p>
          <pre className="mt-4 max-h-32 overflow-auto rounded-md bg-muted p-3 text-xs text-muted-foreground" aria-label="Error details">
            {this.state.error.message}
          </pre>
          <button
            type="button"
            className="mt-5 inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => window.location.reload()}
          >
            Reload terminal
          </button>
        </section>
      </main>
    )
  }
}

import { Component, type ErrorInfo, type ReactNode } from "react"
import { BrandMark } from "./ui/brand-mark"

interface State {
  error: Error | null
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("OpenTrove render error:", error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children

    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-6">
        <div className="card-ring w-full max-w-[520px] rounded-[6px] bg-card p-6">
          <p className="eyebrow flex items-center gap-2 text-danger">
            <BrandMark className="size-3.5 text-danger" />
            RUNTIME ERROR
          </p>
          <h1 className="mt-3 text-[24px] font-[450] tracking-[-0.04em] text-ink">
            The interface failed to render
          </h1>
          <pre className="mt-4 max-h-[220px] overflow-auto rounded-[6px] border border-hairline bg-canvas p-3 font-mono text-[12px] whitespace-pre-wrap text-ink-secondary">
            {this.state.error.message}
          </pre>
          <button
            type="button"
            onClick={() => location.reload()}
            className="mt-5 inline-flex h-9 items-center rounded-[6px] bg-inverted px-4 text-[14px] text-inverted-fg hover:opacity-85"
          >
            Reload OpenTrove
          </button>
        </div>
      </div>
    )
  }
}

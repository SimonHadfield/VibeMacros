'use client'

import React, { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
  fallbackTitle?: string
}

interface State {
  hasError: boolean
  error: Error | null
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  }

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error }
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo)
  }

  private handleRetry = () => {
    this.setState({ hasError: false, error: null })
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            backgroundColor: 'var(--bg-primary, #0f172a)',
            color: 'var(--text-primary, #f8fafc)',
            minHeight: '60vh',
          }}
          className="flex flex-col items-center justify-center p-6 text-center"
        >
          <div
            style={{
              backgroundColor: 'var(--bg-card, #1e293b)',
              borderColor: 'var(--border, #334155)',
            }}
            className="border rounded-2xl p-6 max-w-md w-full shadow-lg"
          >
            <div className="w-12 h-12 rounded-full bg-red-500/10 border border-red-500/20 text-red-400 flex items-center justify-center mx-auto mb-4 text-xl">
              ⚠️
            </div>
            <h2 className="text-base font-semibold mb-2">
              {this.props.fallbackTitle || 'Something went wrong'}
            </h2>
            <p
              style={{ color: 'var(--text-muted, #94a3b8)' }}
              className="text-xs mb-5 leading-relaxed"
            >
              {this.state.error?.message || 'An unexpected rendering error occurred.'}
            </p>
            <div className="flex gap-3 justify-center">
              <button
                onClick={this.handleRetry}
                style={{ backgroundColor: 'var(--accent, #3b82f6)' }}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-white shadow-sm hover:opacity-90 transition-opacity"
              >
                Try Again
              </button>
              <button
                onClick={() => window.location.reload()}
                style={{
                  backgroundColor: 'var(--bg-secondary, #334155)',
                  color: 'var(--text-primary, #f8fafc)',
                }}
                className="px-4 py-2 rounded-xl text-xs font-semibold hover:opacity-90 transition-opacity"
              >
                Reload Page
              </button>
            </div>
          </div>
        </div>
      )
    }

    return this.props.children
  }
}

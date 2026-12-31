import { Component, type ReactNode } from 'react';

// Top-level and per-screen. A bug in Reports must not white-screen the till.
// For reset, re-mounting the boundary (key change by the router) is enough.
interface State { error: Error | null }

export interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: (error: Error, reset: () => void) => ReactNode;
  onError?: (error: Error) => void;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error('ErrorBoundary caught:', error);
    this.props.onError?.(error);
  }

  reset = () => this.setState({ error: null });

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (this.props.fallback) return this.props.fallback(error, this.reset);
    return (
      <div className="panel empty-state" role="alert">
        <p><b>Something went wrong on this screen.</b></p>
        <p>{error.message}</p>
        <button className="btn outline" onClick={this.reset}>Try again</button>
      </div>
    );
  }
}

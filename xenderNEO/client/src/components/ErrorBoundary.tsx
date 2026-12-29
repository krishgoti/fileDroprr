import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RefreshCw, ShieldAlert } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

/**
 * Prevents blank white screens on unexpected runtime errors by showing
 * a clear, friendly recovery screen.
 */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || 'Unexpected error occurred.' };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Error captured for friendly recovery UI
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-neo-canvas flex items-center justify-center p-6">
          <div className="neo-surface rounded-2xl p-8 max-w-md w-full text-center flex flex-col items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-rose-500/15 flex items-center justify-center">
              <ShieldAlert className="w-6 h-6 text-rose-500" />
            </div>
            <h1 className="text-xl font-bold neo-text">Something went wrong</h1>
            <p className="text-sm neo-subtle">
              Don&apos;t worry — your saved files are safe on this device. Reload the page to continue.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="focus-neo inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-neo-blue hover:bg-neo-bright text-white text-sm font-semibold"
            >
              <RefreshCw className="w-4 h-4" />
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

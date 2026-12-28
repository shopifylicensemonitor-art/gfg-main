import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { isMissingPage, reloadOnce } from '@/lib/updates';

interface Props {
  children?: ReactNode;
  /** Another value (the page's address) tries again, so Back works after a problem. */
  resetKey?: string;
  /** Shown while the new version loads. */
  loading?: ReactNode;
  reload?: () => void;
}

interface State {
  error: Error | null;
  reloading: boolean;
}

/** Instead of a blank page: loads the new version after an update, or says what to do. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, reloading: false };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('A page stopped working:', error, info.componentStack);
    if (isMissingPage(error) && reloadOnce(this.props.reload)) this.setState({ reloading: true });
  }

  componentDidUpdate(before: Props) {
    if (this.state.error && !this.state.reloading && before.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    const { error, reloading } = this.state;
    if (!error) return this.props.children;
    if (reloading) return this.props.loading ?? null;
    return (
      <main role="alert" className="flex min-h-screen items-center justify-center bg-background p-4">
        <EmptyState
          icon={AlertTriangle}
          title="This page couldn’t open"
          description={isMissingPage(error) ? 'Check your internet connection, then reload.' : 'Something went wrong here. Reloading usually helps.'}
          action={(
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={this.props.reload ?? (() => window.location.reload())}>Reload</Button>
              <Button variant="outline" asChild><a href="/">Go to start</a></Button>
            </div>
          )}
        />
      </main>
    );
  }
}

import React, { Suspense, type ComponentType } from 'react';
import { NeuronAlert } from 'neudela';
// A page loaded by a federation host brings the styles it is built on (the full app has already
// loaded them in bootstrap / App, in this order, so its cascade is unchanged). The template's
// tokens (:root, .dark-theme) and base styles are global — the host is expected to use neudela.
import 'neudela/style.css';
import '../index.css';
import '../App.css';
import '../layout/layout.css';
import { TEXT } from '../text';

interface ProtectedPageOptions {
  pageName: string;
}

// Same contract as results/fe-lainnya/revenue-sharing-algorithm: every page is lazy and
// wrapped in an error boundary, so a page crash (or, once federated, a failed
// remote load) degrades to a retryable message instead of taking the shell down.
class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  /** What broke is in the console: React puts it there. */
  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="lab-page">
          <NeuronAlert
            variant="danger"
            title={TEXT.page.failed}
            description={TEXT.page.help}
            actions={[{ label: TEXT.problems.retry, onClick: () => this.setState({ hasError: false }) }]}
          />
        </div>
      );
    }
    return this.props.children;
  }
}

export function createProtectedPage(
  factory: () => Promise<{ default: ComponentType<any> }>,
  options: ProtectedPageOptions,
): ComponentType<any> {
  const LazyComponent = React.lazy(factory);

  const ProtectedPage: React.FC = (props) => (
    <ErrorBoundary>
      <Suspense fallback={<div className="lab-page lab-muted">{TEXT.page.loading}</div>}>
        <LazyComponent {...props} />
      </Suspense>
    </ErrorBoundary>
  );

  ProtectedPage.displayName = `Protected(${options.pageName})`;
  return ProtectedPage;
}

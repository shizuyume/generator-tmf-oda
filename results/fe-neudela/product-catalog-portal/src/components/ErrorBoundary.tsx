import React from 'react';
import { NeuronAlert } from 'neudela';
import { TEXT } from '../text';

/** What broke is left out, and can be tried again; the rest of the app stays as it is. */
export default class ErrorBoundary extends React.Component<{ children: React.ReactNode; onRetry: () => void }, { hasError: boolean }> {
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
            actions={[{ label: TEXT.problems.retry, onClick: () => { this.props.onRetry(); this.setState({ hasError: false }); } }]}
          />
        </div>
      );
    }
    return this.props.children;
  }
}

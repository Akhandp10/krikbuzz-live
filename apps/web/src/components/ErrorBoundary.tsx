import { Component, type ReactNode } from 'react';
import { Notice } from './Notice.js';

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="mx-auto max-w-md p-6">
        <Notice title="This page stopped working" action="Reload" onAction={() => window.location.reload()}>
          The match is still going on. Reloading brings you back to the latest ball.
        </Notice>
      </main>
    );
  }
}

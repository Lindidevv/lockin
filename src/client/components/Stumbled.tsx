import { Component, type ReactNode } from 'react';

/** Pages are loaded when they are opened. When one cannot be, or breaks, this says so instead of leaving the screen empty. */
export class Stumbled extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <main className="lesson" role="alert">
        <h1>This page did not open.</h1>
        <p>Your connection may have dropped, or LockIn was updated while you had it open. Nothing you saved is lost.</p>
        <button type="button" className="btn-lime" onClick={() => location.reload()}>
          Try again
        </button>
      </main>
    );
  }
}

import { Component, type ReactNode } from "react";

// Keep navigation and the parent's Markdown draft alive if a lazy chunk cannot be loaded.
export class EditorBoundary extends Component<{ children: ReactNode; fallback: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

import { Component, type ErrorInfo, type ReactNode } from "react";
import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui/primitives";

interface Props { children: ReactNode; /** Changing this (e.g. the current path) clears a previous error. */ resetKey?: string }

/** Shows a reload screen instead of a blank page when rendering throws. */
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  componentDidCatch(error: unknown, info: ErrorInfo) { console.error("Page crashed", error, info.componentStack); }

  componentDidUpdate(prev: Props) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="grid h-full place-items-center p-6 text-center">
        <div>
          <h1 className="text-lg font-semibold">Something went wrong</h1>
          <p className="mt-2 text-sm text-muted-foreground">This page crashed. Your documents and saved chats are not affected.</p>
          <Button className="mt-5" onClick={() => window.location.reload()}><RotateCw />Reload page</Button>
        </div>
      </div>
    );
  }
}

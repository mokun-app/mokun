/**
 * Code-split panes. `lazyPane` wraps a dynamic import in Suspense and an error
 * boundary: a rejected import (offline chunk, stale deploy) shows an alert
 * state with Retry instead of unmounting the app, and Retry re-runs a fresh
 * `import()` because `React.lazy` caches its rejection. `ViewErrorBoundary` is
 * the same alert around the whole app, so a render error never leaves an empty
 * window; Retry mounts its children afresh.
 */

import type { JSX, ReactNode } from "react";
import { Component, Suspense, lazy, useCallback, useRef, useState } from "react";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import type { ThemeMode } from "../theme/tokens.js";
import { Button } from "./Button.js";
import { EmptyState } from "./EmptyState.js";

export function PaneLoading({ mode }: { mode: ThemeMode }): JSX.Element {
  return <EmptyState mode={mode} glyph="circle-notch" text={uiText("chat.common.loading")} />;
}

interface BoundaryProps {
  mode: ThemeMode;
  onRetry: () => void;
  children: ReactNode;
}

class PaneErrorBoundary extends Component<BoundaryProps, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(error: unknown): void {
    console.error(`[lazy-pane] ${unknownErrorMessage(error)}`);
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <EmptyState
        mode={this.props.mode}
        glyph="warning"
        role="alert"
        text={uiText("chat.common.paneLoadFailed")}
        action={
          <Button mode={this.props.mode} variant="secondary" onClick={this.props.onRetry}>
            {uiText("chat.common.retry")}
          </Button>
        }
      />
    );
  }
}

export function ViewErrorBoundary({
  mode,
  children
}: {
  mode: ThemeMode;
  children: ReactNode;
}): JSX.Element {
  const [attempt, setAttempt] = useState(0);
  return (
    <PaneErrorBoundary key={attempt} mode={mode} onRetry={() => setAttempt((n) => n + 1)}>
      {children}
    </PaneErrorBoundary>
  );
}

export function lazyPane<P extends { mode: ThemeMode }>(
  load: () => Promise<(props: P) => ReactNode>
): (props: P) => JSX.Element {
  const create = () => lazy(() => load().then((component) => ({ default: component })));
  return function LazyPane(props: P): JSX.Element {
    const chunk = useRef<ReturnType<typeof create>>(null);
    chunk.current ??= create();
    const [attempt, setAttempt] = useState(0);
    const retry = useCallback(() => {
      chunk.current = create();
      setAttempt((n) => n + 1);
    }, []);
    const Chunk = chunk.current;
    return (
      <PaneErrorBoundary key={attempt} mode={props.mode} onRetry={retry}>
        <Suspense fallback={<PaneLoading mode={props.mode} />}>
          <Chunk {...props} />
        </Suspense>
      </PaneErrorBoundary>
    );
  };
}

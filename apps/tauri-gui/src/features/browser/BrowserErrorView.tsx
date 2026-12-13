/**
 * Covers the page when its navigation failed (`loadError`: the runtime's
 * message and Chromium's code, with Try again) or its tab crashed (Reload).
 * A failed dev address that one of the chat's tasks serves also shows that
 * task and offers "Restart".
 */

import type { JSX } from "react";
import type { BrowserLoadErrorView } from "../../domain/browser-pane.js";
import { Button } from "../../ui/primitives/Button.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { paletteFor, type ThemeMode, layers } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import { BrowserDevTaskPanel } from "./BrowserDevTaskPanel.js";
import type { BrowserTaskRestart } from "./use-browser-task-restart.js";

export interface BrowserErrorViewProps {
  mode: ThemeMode;
  /** A failed navigation, or null for a crashed tab. */
  loadError: BrowserLoadErrorView | null;
  onRetry: () => void;
  /** The restart of the failed address's task; absent where the runtime keeps no task. */
  taskRestart?: BrowserTaskRestart;
}

function ErrorActions({
  mode,
  loadError,
  onRetry,
  taskRestart
}: BrowserErrorViewProps): JSX.Element {
  const task = loadError?.task;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
      {task ? <BrowserDevTaskPanel mode={mode} task={task} /> : null}
      <div style={{ display: "flex", gap: 8 }}>
        <Button mode={mode} variant={task ? "secondary" : "primary"} onClick={onRetry}>
          {loadError ? uiText("browser.error.tryAgain") : uiAction("page.reload").label}
        </Button>
        {task && taskRestart ? (
          <Button
            mode={mode}
            variant="primary"
            disabled={taskRestart.restarting}
            onClick={() => taskRestart.restart(task.taskId)}
          >
            {taskRestart.restarting
              ? uiText("browser.error.restarting")
              : uiText("browser.error.restart")}
          </Button>
        ) : null}
      </div>
      {taskRestart?.error ? <InlineError mode={mode}>{taskRestart.error}</InlineError> : null}
    </div>
  );
}

export function BrowserErrorView(props: BrowserErrorViewProps): JSX.Element {
  const { mode, loadError } = props;
  const detail = loadError ? [loadError.message, loadError.code].filter(Boolean).join(" · ") : "";
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        zIndex: layers.raised,
        display: "flex",
        background: paletteFor(mode).windowBackground
      }}
    >
      <EmptyState
        mode={mode}
        role="alert"
        glyph="warning"
        title={
          loadError ? uiText("browser.error.loadFailedTitle") : uiText("browser.error.crashedTitle")
        }
        text={loadError ? detail : uiText("browser.error.crashedHint")}
        action={<ErrorActions {...props} />}
      />
    </div>
  );
}

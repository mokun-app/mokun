/**
 * The task behind a failed dev address: its command, whether it still runs or
 * how it ended, and the last lines of its output in a scrollable block.
 */

import type { JSX } from "react";
import type { BrowserDevTaskView } from "../../domain/browser-dev-task.js";
import { uiText } from "../../i18n/ui-text.js";
import {
  fontStacks,
  paletteFor,
  radii,
  sizeStyle,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";

export function devTaskStatus(task: BrowserDevTaskView): string {
  if (task.status === "running") return uiText("browser.error.taskRunning");
  if (task.exitCode !== undefined) {
    return uiText("browser.error.taskExitedCode", { code: task.exitCode });
  }
  if (task.signal) return uiText("browser.error.taskExitedSignal", { signal: task.signal });
  return uiText("browser.error.taskExited");
}

export function BrowserDevTaskPanel({
  mode,
  task
}: {
  mode: ThemeMode;
  task: BrowserDevTaskView;
}): JSX.Element {
  const palette = paletteFor(mode);
  const failed = task.status === "exited" && task.exitCode !== 0;
  return (
    <div
      data-role="dev-task"
      style={{
        width: "100%",
        maxWidth: 520,
        display: "flex",
        flexDirection: "column",
        gap: 6,
        textAlign: "left"
      }}
    >
      <div style={{ display: "flex", gap: 8, alignItems: "baseline", ...sizeStyle("caption") }}>
        <span style={{ color: failed ? palette.danger : palette.inkMuted }}>
          {devTaskStatus(task)}
        </span>
        <code
          style={{
            fontFamily: fontStacks.mono,
            color: palette.ink,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
        >
          {task.command}
        </code>
      </div>
      {task.log.length > 0 ? (
        <pre
          tabIndex={0}
          aria-label={uiText("browser.error.taskLog")}
          style={{
            margin: 0,
            padding: 8,
            maxHeight: 160,
            overflow: "auto",
            fontFamily: fontStacks.mono,
            ...sizeStyle("caption"),
            color: palette.ink,
            background: palette.panelMuted,
            border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`,
            borderRadius: radii.row,
            whiteSpace: "pre-wrap",
            overflowWrap: "anywhere"
          }}
        >
          {task.log.join("\n")}
        </pre>
      ) : null}
    </div>
  );
}

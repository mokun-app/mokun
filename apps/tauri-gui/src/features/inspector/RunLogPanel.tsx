/**
 * The Background slot: the agent's background shell work — running tasks with a stop, then the
 * ones that finished. Mirrors `Inspector/InspectorBackgroundPanel.swift`; what the agent ran in the
 * foreground is already inline in the transcript.
 */

import type { JSX } from "react";
import { useState } from "react";
import type { BackgroundTaskItem } from "../../domain/background-task.js";
import { backgroundTaskUptime } from "../../domain/background-task.js";
import { SLOT_GLYPHS } from "./InspectorSlotButton.js";
import { NO_TASKS, runningTaskCount, type BackgroundTasks } from "./use-background-tasks.js";
import { uiText } from "../../i18n/ui-text.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { PaneHeader } from "../../ui/primitives/PaneHeader.js";
import { PanelSection, PanelSectionHeader, PanelStack } from "../../ui/primitives/PanelList.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  fontStacks,
  paletteFor,
  withAlpha,
  type ThemeMode,
  radii,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";

function taskStatusLabel(status: string): string {
  switch (status) {
    case "running":
      return uiText("inspector.runLog.taskStatusRunning");
    case "completed":
      return uiText("inspector.runLog.taskStatusCompleted");
    case "failed":
      return uiText("inspector.runLog.taskStatusFailed");
    case "killed":
      return uiText("inspector.runLog.taskStatusKilled");
    case "error":
      return uiText("inspector.runLog.taskStatusError");
    default:
      return status;
  }
}

/** Only a run that ended well carries the check mark. */
function taskGlyph(status: string): string {
  if (status === "running") return "play";
  if (status === "completed") return "check-circle";
  return status === "killed" ? "stop-circle" : "x-circle";
}

function BackgroundTaskRow({
  mode,
  task,
  onKill
}: {
  mode: ThemeMode;
  task: BackgroundTaskItem;
  onKill: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const running = task.status === "running";
  const failed = task.status === "failed" || task.status === "error";
  const tint = running ? palette.accent : failed ? palette.danger : palette.inkMuted;
  const uptime = backgroundTaskUptime(task, Date.now());
  return (
    <div
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 8,
        padding: 10,
        borderRadius: radii.tile,
        border: `1px solid ${withAlpha(palette.borderSoft, 0.78)}`,
        background: withAlpha(palette.panelBackground, 0.82)
      }}
    >
      <span style={{ color: tint, paddingTop: 1 }}>
        <PhosphorGlyph id={taskGlyph(task.status)} size={iconSizes.caption} />
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span
          style={{
            display: "-webkit-box",
            WebkitLineClamp: 2,
            WebkitBoxOrient: "vertical",
            overflow: "hidden",
            fontFamily: fontStacks.mono,
            ...sizeStyle("monoCaption", "semibold"),
            color: palette.ink,
            whiteSpace: "pre-wrap",
            overflowWrap: "anywhere"
          }}
        >
          {task.command}
        </span>
        <span
          style={{
            display: "flex",
            gap: 6,
            marginTop: 4,
            ...sizeStyle("badge"),
            color: running ? palette.accent : palette.inkMuted
          }}
        >
          <span>{taskStatusLabel(task.status)}</span>
          {uptime ? <span style={{ color: palette.inkMuted }}>{uptime}</span> : null}
          {task.pid !== null ? (
            <span style={{ color: palette.inkMuted }}>
              {uiText("inspector.runLog.taskPid", { pid: task.pid })}
            </span>
          ) : null}
        </span>
      </span>
      {running ? (
        <button
          type="button"
          aria-label={uiText("inspector.runLog.taskKill")}
          title={uiText("inspector.runLog.taskKill")}
          onClick={onKill}
          style={{ color: palette.danger, flexShrink: 0, paddingTop: 1 }}
        >
          <PhosphorGlyph id="x-circle" size={iconSizes.caption} />
        </button>
      ) : null}
    </div>
  );
}

/** The polled tasks as two sections: the running ones under a plain header, the finished ones behind a collapsible one. */
function BackgroundTaskSections({
  mode,
  background
}: {
  mode: ThemeMode;
  background: BackgroundTasks;
}): JSX.Element {
  const [finishedOpen, setFinishedOpen] = useState(true);
  const running = background.tasks.filter((task) => task.status === "running");
  const finished = background.tasks.filter((task) => task.status !== "running");
  const rows = (tasks: BackgroundTaskItem[]): JSX.Element => (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {tasks.map((task) => (
        <BackgroundTaskRow
          key={task.taskId}
          mode={mode}
          task={task}
          onKill={() => void background.kill(task)}
        />
      ))}
    </div>
  );
  return (
    <div style={{ padding: "14px 14px 0", flexShrink: 0 }}>
      <PanelStack mode={mode}>
        {running.length > 0 ? (
          <PanelSection label={uiText("inspector.runLog.taskStatusRunning")}>
            <PanelSectionHeader
              mode={mode}
              title={uiText("inspector.runLog.taskStatusRunning")}
              count={String(running.length)}
            />
            {rows(running)}
          </PanelSection>
        ) : null}
        {finished.length > 0 ? (
          <PanelSection label={uiText("inspector.runLog.tasksFinished")}>
            <PanelSectionHeader
              mode={mode}
              title={uiText("inspector.runLog.tasksFinished")}
              count={String(finished.length)}
              open={finishedOpen}
              onToggle={() => setFinishedOpen((open) => !open)}
            />
            {finishedOpen ? rows(finished) : null}
          </PanelSection>
        ) : null}
      </PanelStack>
    </div>
  );
}

export interface RunLogPanelProps {
  mode: ThemeMode;
  /** The polled background tasks (`useBackgroundTasks`). */
  background?: BackgroundTasks;
}

/** The Background slot (Swift `InspectorBackgroundPanel`): what the agent runs in the background; foreground commands are inline in the transcript. */
export function RunLogPanel({ mode, background = NO_TASKS }: RunLogPanelProps): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: 0, height: "100%" }}>
      <PaneHeader mode={mode} divider="section">
        <PhosphorGlyph id={SLOT_GLYPHS.runlog} size={iconSizes.inline} />
        {uiText("inspector.runLog.running", { count: runningTaskCount(background.tasks) })}
      </PaneHeader>
      {background.error ? (
        <p style={{ margin: "8px 14px 0", ...sizeStyle("caption"), color: palette.danger }}>
          {background.error}
        </p>
      ) : null}
      {background.tasks.length > 0 ? (
        <div style={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
          <BackgroundTaskSections mode={mode} background={background} />
        </div>
      ) : background.error ? null : (
        <EmptyState
          mode={mode}
          glyph={SLOT_GLYPHS.runlog}
          title={uiText("inspector.runLog.emptyTitle")}
          text={uiText("inspector.runLog.emptyText")}
        />
      )}
    </div>
  );
}

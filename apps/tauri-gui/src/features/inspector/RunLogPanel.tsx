/**
 * The Background slot: the agent's background shell work — running tasks with a stop, then the
 * ones that finished. Mirrors `Inspector/InspectorBackgroundPanel.swift`; what the agent ran in the
 * foreground is already inline in the transcript.
 */

import type { JSX } from "react";
import { useEffect, useState } from "react";
import type { BackgroundTaskItem } from "../../domain/background-task.js";
import { backgroundTaskUptime } from "../../domain/background-task.js";
import { SLOT_GLYPHS } from "./InspectorSlotButton.js";
import {
  NO_TASKS,
  POLL_MS,
  runningTaskCount,
  type BackgroundTasks
} from "./use-background-tasks.js";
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

function taskStatusLabel({ status, stoppedByUser }: BackgroundTaskItem): string {
  switch (status) {
    case "running":
      return uiText("inspector.runLog.taskStatusRunning");
    case "completed":
      return uiText("inspector.runLog.taskStatusCompleted");
    case "failed":
      return uiText("inspector.runLog.taskStatusFailed");
    case "killed":
      return stoppedByUser
        ? uiText("inspector.runLog.taskStatusStoppedByYou")
        : uiText("inspector.runLog.taskStatusKilled");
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

/** The time, each second while `ticking`. */
function useNow(ticking: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [ticking]);
  return ticking ? now : Date.now();
}

/** What the task printed, read again on the panel's cadence while it runs. */
function TaskOutput(props: {
  mode: ThemeMode;
  task: BackgroundTaskItem;
  read: BackgroundTasks["read"];
}): JSX.Element | null {
  const { task, read } = props;
  const palette = paletteFor(props.mode);
  const [output, setOutput] = useState<string | null>(null);
  const running = task.status === "running";
  useEffect(() => {
    let current = true;
    const load = (): void =>
      void read(task.taskId).then((text) => {
        if (current && text !== null) setOutput(text.trim());
      });
    load();
    const timer = running ? setInterval(load, POLL_MS) : undefined;
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [read, task.taskId, running]);
  if (output === null) return null;
  return (
    <pre
      style={{
        margin: "8px 0 0",
        maxHeight: 220,
        overflow: "auto",
        fontFamily: fontStacks.mono,
        ...sizeStyle("monoCaption"),
        color: output ? palette.inkSecondary : palette.inkMuted,
        whiteSpace: "pre-wrap",
        overflowWrap: "anywhere",
        userSelect: "text"
      }}
    >
      {output || uiText("inspector.runLog.taskNoOutput")}
    </pre>
  );
}

function TaskFacts({ mode, task }: { mode: ThemeMode; task: BackgroundTaskItem }): JSX.Element {
  const palette = paletteFor(mode);
  const running = task.status === "running";
  const muted = { color: palette.inkMuted };
  const uptime = backgroundTaskUptime(task, useNow(running));
  return (
    <span
      style={{
        display: "flex",
        gap: 6,
        marginTop: 4,
        ...sizeStyle("badge"),
        color: running ? palette.accent : palette.inkMuted
      }}
    >
      <span>{taskStatusLabel(task)}</span>
      {uptime ? <span style={muted}>{uptime}</span> : null}
      {task.pid !== null ? (
        <span style={muted}>{uiText("inspector.runLog.taskPid", { pid: task.pid })}</span>
      ) : null}
    </span>
  );
}

/** The title of a chat other than the open one; null for the open chat, which needs no naming. */
export type OtherChatTitle = (sessionId: string) => string | null;

/** The row's own button: the command and its facts; a click opens the output below. */
function TaskToggle(props: {
  mode: ThemeMode;
  task: BackgroundTaskItem;
  chatTitle: string | null;
  open: boolean;
  onToggle: () => void;
}): JSX.Element {
  const { mode, task, open } = props;
  const palette = paletteFor(mode);
  const failed = task.status === "failed" || task.status === "error";
  const tint =
    task.status === "running" ? palette.accent : failed ? palette.danger : palette.inkMuted;
  return (
    <button
      type="button"
      aria-expanded={open}
      title={uiText(open ? "inspector.runLog.taskHideOutput" : "inspector.runLog.taskShowOutput")}
      onClick={props.onToggle}
      style={{ display: "flex", gap: 8, flex: 1, minWidth: 0, textAlign: "start" }}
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
        {props.chatTitle ? (
          <span
            style={{
              display: "block",
              marginTop: 4,
              ...sizeStyle("badge"),
              color: palette.inkSecondary,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap"
            }}
          >
            {props.chatTitle}
          </span>
        ) : null}
        <TaskFacts mode={mode} task={task} />
      </span>
      <span style={{ color: palette.inkMuted, paddingTop: 2 }}>
        <PhosphorGlyph id={open ? "caret-down" : "caret-right"} size={iconSizes.chevron} />
      </span>
    </button>
  );
}

function BackgroundTaskRow({
  mode,
  task,
  chatTitle,
  background
}: {
  mode: ThemeMode;
  task: BackgroundTaskItem;
  chatTitle: string | null;
  background: BackgroundTasks;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [open, setOpen] = useState(false);
  return (
    <div
      style={{
        padding: 10,
        borderRadius: radii.tile,
        border: `1px solid ${withAlpha(palette.borderSoft, 0.78)}`,
        background: withAlpha(palette.panelBackground, 0.82)
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
        <TaskToggle
          mode={mode}
          task={task}
          chatTitle={chatTitle}
          open={open}
          onToggle={() => setOpen(!open)}
        />
        {task.status === "running" ? (
          <button
            type="button"
            aria-label={uiText("inspector.runLog.taskKill")}
            title={uiText("inspector.runLog.taskKill")}
            onClick={() => void background.kill(task)}
            style={{ color: palette.danger, flexShrink: 0, paddingTop: 1 }}
          >
            <PhosphorGlyph id="x-circle" size={iconSizes.caption} />
          </button>
        ) : null}
      </div>
      {open ? <TaskOutput mode={mode} task={task} read={background.read} /> : null}
    </div>
  );
}

/** The polled tasks as two sections: the running ones under a plain header, the finished ones behind a collapsible one. */
function BackgroundTaskSections({
  mode,
  otherChatTitle,
  background
}: {
  mode: ThemeMode;
  otherChatTitle: OtherChatTitle;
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
          chatTitle={task.sessionId === null ? null : otherChatTitle(task.sessionId)}
          background={background}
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
  otherChatTitle?: OtherChatTitle;
}

const NO_TITLE: OtherChatTitle = () => null;

/** The Background slot (Swift `InspectorBackgroundPanel`): what the agent runs in the background; foreground commands are inline in the transcript. */
export function RunLogPanel({
  mode,
  background = NO_TASKS,
  otherChatTitle = NO_TITLE
}: RunLogPanelProps): JSX.Element {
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
          <BackgroundTaskSections
            mode={mode}
            otherChatTitle={otherChatTitle}
            background={background}
          />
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

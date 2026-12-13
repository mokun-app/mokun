/**
 * The agent list, one card with hairline separators. A row: a tile by trigger
 * kind, the title and `@handle`, "trigger summary · description", the status
 * pill with a small line under it (next run / start time). A row opens the
 * editor; "Run now" starts a manual run chat.
 */

import { useId, type JSX } from "react";
import {
  agentRowState,
  agentRowStateText,
  nextRunText,
  startedText,
  triggerGlyph,
  triggersSummary,
  type AgentRowState
} from "../../domain/agent-triggers.js";
import type { ChatProjectSummary } from "../../application/session-store.js";
import { diagnosticPillText } from "../../domain/agent-inbox.js";
import {
  agentKey,
  type AgentDidNotRunView,
  type AgentPendingView,
  type AgentTriggerDiagnosticView,
  type AgentView
} from "../../domain/agents.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Badge, type BadgeTone } from "../../ui/primitives/Badge.js";
import { Button } from "../../ui/primitives/Button.js";
import { Switch } from "../../ui/primitives/Switch.js";
import { ProjectTag } from "./AgentHomePicker.js";
import { needsTrust } from "./AgentTrustCard.js";
import { AgentDidNotRunNote } from "./AgentDidNotRunNote.js";
import { AgentPendingNote } from "./AgentPendingNote.js";
import { AgentRowError, type RowError } from "./AgentRowError.js";
import {
  controlSizes,
  fontStacks,
  paletteFor,
  radii,
  type ThemeMode,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";

const TONE: Readonly<Record<AgentRowState, BadgeTone>> = {
  waiting: "warning",
  running: "accent",
  failed: "danger",
  scheduled: "success",
  idle: "muted"
};

function rowSummary(agent: AgentView, triggersHidden: boolean): string {
  if (triggersHidden) return agent.description;
  const triggers = triggersSummary(agent.triggers, agent.triggerSummaries);
  return agent.description ? `${triggers} · ${agent.description}` : triggers;
}

/** The small line under the pill: the next run, else when the last one started. */
function rowNote(agent: AgentView, state: AgentRowState, now?: Date): string | null {
  if (state === "scheduled" && agent.nextRunAt) {
    const next = nextRunText(agent.nextRunAt, now);
    return next ? uiText("agents.list.next", { when: next }) : null;
  }
  return agent.lastRun && state !== "idle"
    ? uiText("agents.list.started", { time: startedText(agent.lastRun.startedAt) })
    : null;
}

/** What keeps this agent's triggers from firing (a watcher that broke, a folder that is gone). */
function triggerProblemsOf(
  agent: AgentView,
  all: readonly AgentTriggerDiagnosticView[]
): AgentTriggerDiagnosticView[] {
  return all.filter(
    (entry) =>
      entry.agent === agent.name &&
      (entry.projectId === "" || !agent.projectId || entry.projectId === agent.projectId)
  );
}

/** A row's quiet project mark: its home's badge and name; none for an automation without a project. */
interface HomeTag {
  project: ChatProjectSummary | null;
  name: string;
}

function homeTagOf(agent: AgentView, homes: readonly ChatProjectSummary[] | null): HomeTag | null {
  if (!homes || !agent.homeProjectId) return null;
  const project = homes.find((entry) => entry.id === agent.homeProjectId) ?? null;
  return { project, name: project?.name ?? agent.homeProjectName ?? agent.homeProjectId };
}

/** The row's open button: named by the title, the badges and summary are its description. */
function AgentRowButton({
  mode,
  agent,
  state,
  paused,
  triggersHidden,
  triggerDiagnostics,
  pending,
  now,
  homeTag,
  onOpen
}: {
  mode: ThemeMode;
  agent: AgentView;
  state: AgentRowState;
  paused: boolean;
  homeTag: HomeTag | null;
  triggersHidden: boolean;
  triggerDiagnostics: readonly AgentTriggerDiagnosticView[];
  pending: readonly AgentPendingView[];
  now?: Date | undefined;
  onOpen: (agent: AgentView) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const note = paused ? null : rowNote(agent, state, now);
  // The trust pill says it already; the preflight's own `needs_trust` fact would repeat it.
  const problems = (agent.diagnostics ?? []).filter((fact) => fact.code !== "needs_trust");
  const brokenTriggers = triggersHidden ? [] : triggerProblemsOf(agent, triggerDiagnostics);
  const facts = useId();
  return (
    <button
      type="button"
      aria-label={agent.title}
      aria-describedby={`${facts}-summary ${facts}-state`}
      onClick={() => onOpen(agent)}
      style={{
        flex: 1,
        minWidth: 0,
        display: "flex",
        alignItems: "center",
        gap: 12,
        padding: 14,
        border: 0,
        background: "transparent",
        textAlign: "start",
        color: palette.ink
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: controlSizes.row,
          height: controlSizes.row,
          flexShrink: 0,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: radii.control,
          background: palette.panelMuted,
          color: palette.inkSecondary
        }}
      >
        <PhosphorGlyph id={triggerGlyph(agent.triggers)} size={iconSizes.toolbar} />
      </span>
      <span style={{ display: "grid", gap: 2, minWidth: 0, flex: 1 }}>
        <span style={{ display: "flex", alignItems: "baseline", gap: 8, minWidth: 0 }}>
          <strong style={{ ...sizeStyle("body", "semibold") }}>{agent.title}</strong>
          <span
            style={{
              fontFamily: fontStacks.mono,
              ...sizeStyle("caption"),
              color: palette.inkMuted
            }}
          >
            @{agent.name}
          </span>
          {homeTag ? (
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                minWidth: 0,
                ...sizeStyle("caption"),
                color: palette.inkMuted
              }}
            >
              <ProjectTag mode={mode} project={homeTag.project} name={homeTag.name} size={16} />
            </span>
          ) : null}
          {agent.readOnly ? <Badge mode={mode}>{uiText("agents.list.readOnly")}</Badge> : null}
          {needsTrust(agent) ? (
            <Badge mode={mode} tone="warning">
              {uiText("agents.trust.pill")}
            </Badge>
          ) : null}
          {problems.length > 0 ? (
            <Badge mode={mode} tone="warning">
              {diagnosticPillText(problems)}
            </Badge>
          ) : null}
        </span>
        <span
          id={`${facts}-summary`}
          style={{ ...sizeStyle("caption"), color: palette.inkSecondary }}
        >
          {rowSummary(agent, triggersHidden)}
        </span>
        {triggersHidden ? null : <AgentPendingNote mode={mode} pending={pending} now={now} />}
        {brokenTriggers.map((entry) => (
          <span
            key={entry.message}
            role="note"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              ...sizeStyle("caption"),
              color: palette.warning
            }}
          >
            <PhosphorGlyph id="warning" size={iconSizes.caption} />
            {uiText("agents.list.triggerProblem", { message: entry.message })}
          </span>
        ))}
      </span>
      <span
        id={`${facts}-state`}
        style={{ display: "grid", gap: 4, justifyItems: "end", flexShrink: 0 }}
      >
        <Badge mode={mode} tone={paused ? "warning" : TONE[state]}>
          {paused ? uiText("agents.pause.pill") : agentRowStateText(state)}
        </Badge>
        {note && !triggersHidden ? (
          <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>{note}</span>
        ) : null}
      </span>
    </button>
  );
}

/** Pause switch and Run now, beside the open button. */
function AgentRowControls({
  mode,
  agent,
  pausable,
  onRunNow,
  onSetPaused
}: {
  mode: ThemeMode;
  agent: AgentView;
  pausable: boolean;
  onRunNow: (agent: AgentView) => void;
  onSetPaused: (agent: AgentView, paused: boolean) => void;
}): JSX.Element {
  return (
    <div
      role="group"
      aria-label={agent.title}
      style={{ paddingInlineEnd: 12, display: "flex", alignItems: "center", gap: 10 }}
    >
      {pausable ? (
        <Switch
          mode={mode}
          size="small"
          checked={!agent.paused}
          label={uiText("agents.pause.agent", { name: agent.title })}
          onToggle={() => onSetPaused(agent, !agent.paused)}
        />
      ) : null}
      <Button
        mode={mode}
        size="compact"
        aria-label={uiText("agents.list.runNowFor", { name: agent.title })}
        title={uiText("agents.list.runNowHint")}
        onClick={() => onRunNow(agent)}
      >
        <PhosphorGlyph id="lightning" size={iconSizes.inline} />
        {uiText("agents.list.runNow")}
      </Button>
    </div>
  );
}

function AgentRow({
  mode,
  agent,
  triggerDiagnostics,
  pending,
  didNotRun,
  error,
  triggersHidden,
  now,
  first,
  homeTag,
  onOpen,
  onCheck,
  onRunNow,
  onSetPaused
}: {
  mode: ThemeMode;
  agent: AgentView;
  homeTag: HomeTag | null;
  triggerDiagnostics: readonly AgentTriggerDiagnosticView[];
  pending: readonly AgentPendingView[];
  didNotRun: AgentDidNotRunView | undefined;
  /** The failure of this row's last action. */
  error: RowError | null;
  triggersHidden: boolean;
  now?: Date | undefined;
  first: boolean;
  onOpen: (agent: AgentView) => void;
  onCheck: (agent: AgentView) => void;
  onRunNow: (agent: AgentView) => void;
  onSetPaused: (agent: AgentView, paused: boolean) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const state = agentRowState(agent);
  const paused = agent.paused && (state === "scheduled" || state === "idle");
  return (
    <li style={{ borderTop: first ? "none" : `1px solid ${palette.borderSoft}` }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <AgentRowButton
          mode={mode}
          agent={agent}
          state={state}
          paused={paused}
          homeTag={homeTag}
          triggersHidden={triggersHidden}
          triggerDiagnostics={triggerDiagnostics}
          pending={pending}
          now={now}
          onOpen={onOpen}
        />
        <AgentRowControls
          mode={mode}
          agent={agent}
          pausable={!triggersHidden && !agent.readOnly}
          onRunNow={onRunNow}
          onSetPaused={onSetPaused}
        />
      </div>
      {didNotRun && pending.length === 0 && !triggersHidden ? (
        <div style={{ padding: "0 14px 12px" }}>
          <AgentDidNotRunNote
            mode={mode}
            didNotRun={didNotRun}
            now={now}
            onCheck={() => onCheck(agent)}
          />
        </div>
      ) : null}
      {error ? <AgentRowError mode={mode} error={error} /> : null}
    </li>
  );
}

export function AgentList(props: {
  mode: ThemeMode;
  agents: readonly AgentView[];
  triggerDiagnostics?: readonly AgentTriggerDiagnosticView[];
  /** What waits to start for an agent (a trigger that fired, retried later). */
  pendingOf?: (agent: AgentView) => readonly AgentPendingView[];
  /** The latest occurrence that did not run (shown when nothing waits to start). */
  didNotRunOf?: (agent: AgentView) => AgentDidNotRunView | undefined;
  /** The failure of the last Run now / Pause, shown under the row it belongs to. */
  error?: RowError | null;
  triggersHidden: boolean;
  /** The Chat tab: the chat projects, so a row can show its home. Absent in the code runtime. */
  homes?: readonly ChatProjectSummary[] | null;
  now?: Date;
  onOpen: (agent: AgentView) => void;
  /** Opens the agent's editor on its readiness check. */
  onCheck: (agent: AgentView) => void;
  onRunNow: (agent: AgentView) => void;
  onSetPaused: (agent: AgentView, paused: boolean) => void;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <ul
      style={{
        listStyle: "none",
        margin: 0,
        padding: 0,
        borderRadius: radii.card,
        border: `1px solid ${palette.borderSoft}`,
        background: palette.panelBackground
      }}
    >
      {props.agents.map((agent, index) => (
        <AgentRow
          key={agentKey(agent)}
          mode={props.mode}
          agent={agent}
          triggerDiagnostics={props.triggerDiagnostics ?? []}
          pending={props.pendingOf?.(agent) ?? []}
          didNotRun={props.didNotRunOf?.(agent)}
          error={props.error?.key === agentKey(agent) ? props.error : null}
          homeTag={homeTagOf(agent, props.homes ?? null)}
          triggersHidden={props.triggersHidden}
          now={props.now}
          first={index === 0}
          onOpen={props.onOpen}
          onCheck={props.onCheck}
          onRunNow={props.onRunNow}
          onSetPaused={props.onSetPaused}
        />
      ))}
    </ul>
  );
}

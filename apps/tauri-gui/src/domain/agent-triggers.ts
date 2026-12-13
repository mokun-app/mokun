/**
 * How the Agents page words triggers, next runs and run states. Pure over the
 * decoded agent facts (`domain/agents.ts`); timing itself is the runtime's
 * (`agent/agent-runs/schedule.ts`), the client only formats what it reports.
 */

import { uiText } from "../i18n/ui-text.js";
import {
  AGENT_WEEKDAYS,
  type AgentScheduleTrigger,
  type AgentTrigger,
  type AgentView,
  type AgentWeekday
} from "./agents.js";
import { formatLocale } from "./ui-locale.js";

/** A Monday: day names come from `Intl`, in the UI language. */
const MONDAY = Date.UTC(2024, 0, 1);
/** @provenance derived Milliseconds in a calendar day (24 × 60 × 60 × 1000). */
const DAY_MS = 86_400_000;

export function weekdayName(day: AgentWeekday, width: "long" | "short" = "long"): string {
  const index = AGENT_WEEKDAYS.indexOf(day);
  return new Intl.DateTimeFormat(formatLocale, { weekday: width, timeZone: "UTC" }).format(
    new Date(MONDAY + index * DAY_MS)
  );
}

/**
 * The line for a trigger: the runtime's wording (`summary`, in the UI language);
 * the raw kind only when the runtime sent none. Wording is the runtime's —
 * the client holds no second grammar of schedules.
 */
export function triggerLabel(trigger: AgentTrigger, summary?: string): string {
  return summary || trigger.kind;
}

/**
 * One line for a list row; "Only when you ask" when the agent has no trigger.
 */
export function triggersSummary(
  triggers: readonly AgentTrigger[],
  summaries: readonly string[] = []
): string {
  return triggers.length === 0
    ? uiText("agents.trigger.manualOnly")
    : triggers.map((trigger, index) => triggerLabel(trigger, summaries[index])).join(" · ");
}

export function defaultScheduleTrigger(): AgentScheduleTrigger {
  return { kind: "schedule", every: "weekday", at: "08:00" };
}

/** The trigger chips of the describe card: they only pre-fill the editor. */
export const TRIGGER_CHIPS = ["daily", "folder", "manual"] as const;
export type TriggerChipId = (typeof TRIGGER_CHIPS)[number];

export function dailyScheduleTrigger(): AgentScheduleTrigger {
  return { kind: "schedule", every: "day", at: "08:00" };
}

/** "Today 08:00", "Tomorrow 08:00", "Fri 08:00" within a week, else the date. */
export function nextRunText(iso: string, now: Date = new Date()): string | null {
  const when = new Date(iso);
  if (Number.isNaN(when.getTime())) return null;
  const time = new Intl.DateTimeFormat(formatLocale, { hour: "numeric", minute: "2-digit" }).format(
    when
  );
  const dayStart = (date: Date): number =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const days = Math.round((dayStart(when) - dayStart(now)) / DAY_MS);
  if (days <= 0) return uiText("agents.nextRun.today", { time });
  if (days === 1) return uiText("agents.nextRun.tomorrow", { time });
  const day =
    days < 7
      ? new Intl.DateTimeFormat(formatLocale, { weekday: "short" }).format(when)
      : new Intl.DateTimeFormat(formatLocale, { day: "numeric", month: "short" }).format(when);
  return uiText("agents.nextRun.on", { day, time });
}

export type AgentRowState = "waiting" | "running" | "failed" | "scheduled" | "idle";

/** The glyph of one trigger: a clock, a folder, a warning for a kind this client cannot edit. */
export function triggerKindGlyph(trigger: AgentTrigger): string {
  if (trigger.kind === "schedule") return "clock";
  return trigger.kind === "folder" ? "folder" : "warning";
}

/** The glyph of a row's tile: its first trigger's kind, a chat for mention-only agents. */
export function triggerGlyph(triggers: readonly AgentTrigger[]): string {
  const first = triggers[0];
  return first ? triggerKindGlyph(first) : "chat-circle";
}

/** "14:31" style clock for an epoch-ms instant. */
export function startedText(startedAt: number): string {
  return new Intl.DateTimeFormat(formatLocale, { hour: "numeric", minute: "2-digit" }).format(
    new Date(startedAt)
  );
}

/** The state an agent row shows: a run that waits on you beats everything. */
export function agentRowState(agent: AgentView): AgentRowState {
  if (agent.waiting || agent.lastRun?.status === "waiting") return "waiting";
  if (agent.lastRun?.status === "running") return "running";
  if (agent.lastRun?.status === "failed") return "failed";
  return agent.nextRunAt || agent.triggers.length > 0 ? "scheduled" : "idle";
}

export function agentRowStateText(state: AgentRowState): string {
  return uiText(`agents.state.${state}`);
}

/**
 * Sub-agent projection — mirrors Swift `SubAgentSupport.swift`, the sub-agent
 * branch of `groupMessages` (`ChatMessageGrouping.swift`) and the rail helpers
 * in `SubAgentViews.swift`.
 *
 * Runtime owners: `activeSubAgents` (`SubAgentInfo[]` in
 * `contracts/agent-state.ts`, patched as a scalar) carries the live roster
 * and `currentAction`; the transcript carries each run as one `system`
 * start notice with the run record (`StoreMessage.subAgentRun`,
 * `presentation/sub-agent-run.ts`): status, steps, activity. The record marks
 * the start and drives the row and dialog; the runtime also builds it for
 * stored sessions.
 * This module never invents a label table.
 */

import { PRESENTATION_ICONS, type ChatMessage, type PresentationIcon } from "./presentation.js";
import { uiText } from "../i18n/ui-text.js";
import { isRecord } from "./is-record.js";

/**
 * Runtime spawn kinds: `explore` is a read-only investigator, `general` a
 * full-tool worker. A completed agent may return to `running` when the main
 * agent messages it.
 */
export type SubAgentType = "explore" | "general";
export type SubAgentStatus = "pending" | "running" | "completed" | "error";

export interface SubAgentView {
  id: string;
  name: string;
  /** Drink key of the agent's icon (`subAgentIconUrl`). */
  icon?: string;
  type: SubAgentType;
  status: SubAgentStatus;
  goal: string;
  currentAction?: string;
}

/**
 * Every agent is named after a coffee drink and carries its picture; the
 * runtime picks the drink, the wire names it. `contracts/sub-agent-icons.json`
 * is the list both sides share; a test pins this copy to it.
 */
export const SUB_AGENT_ICON_KEYS: readonly string[] = [
  "espresso",
  "ristretto",
  "lungo",
  "doppio",
  "cortado",
  "macchiato",
  "latte",
  "cappuccino",
  "affogato",
  "americano",
  "breve",
  "piccolo",
  "galao",
  "corretto",
  "romano",
  "cafezinho",
  "marocchino",
  "cortadito",
  "bombon",
  "mazagran",
  "frappe",
  "freddo",
  "dalgona",
  "espressino"
];

export const SUB_AGENT_FALLBACK_ICON = "espresso";

/**
 * Served path of an agent's icon. Only keys from the known list build a path,
 * so a value off the wire can never name another file.
 */
export function subAgentIconUrl(icon?: string): string {
  const key =
    icon !== undefined && SUB_AGENT_ICON_KEYS.includes(icon) ? icon : SUB_AGENT_FALLBACK_ICON;
  return `/sub-agent-icons/${key}.svg`;
}

const STATUSES: ReadonlySet<string> = new Set(["pending", "running", "completed", "error"]);

function readSubAgent(value: unknown): SubAgentView | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || value.id.length === 0) return null;
  if (typeof value.name !== "string") return null;
  const status =
    typeof value.status === "string" && STATUSES.has(value.status)
      ? (value.status as SubAgentStatus)
      : null;
  if (!status) return null;
  const view: SubAgentView = {
    id: value.id,
    name: value.name,
    type: value.type === "explore" ? "explore" : "general",
    status,
    goal: typeof value.goal === "string" ? value.goal : ""
  };
  if (typeof value.currentAction === "string" && value.currentAction.trim().length > 0) {
    view.currentAction = value.currentAction;
  }
  if (typeof value.icon === "string" && value.icon.length > 0) view.icon = value.icon;
  return view;
}

/** Decode the `activeSubAgents` scalar; malformed rows drop, never the list. */
export function readActiveSubAgents(value: unknown): SubAgentView[] {
  if (!Array.isArray(value)) return [];
  const agents: SubAgentView[] = [];
  for (const entry of value) {
    const agent = readSubAgent(entry);
    if (agent) agents.push(agent);
  }
  return agents;
}

export function sameSubAgents(a: SubAgentView[], b: SubAgentView[]): boolean {
  if (a === b) return true;
  return (
    a.length === b.length &&
    a.every((agent, index) => {
      const other = b[index];
      return (
        other !== undefined &&
        agent.id === other.id &&
        agent.name === other.name &&
        agent.icon === other.icon &&
        agent.type === other.type &&
        agent.status === other.status &&
        agent.goal === other.goal &&
        agent.currentAction === other.currentAction
      );
    })
  );
}

export function subAgentGoalPreview(text: string, limit = 96): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  if (cleaned.length <= limit) return cleaned;
  return `${cleaned.slice(0, limit).trim()}…`;
}

export interface SubAgentBlock {
  kind: "subAgent";
  /** Stable React key — Swift `sa_<startMessage.id>`. */
  key: string;
  start: ChatMessage;
  record: SubAgentRunView;
}

export type SubAgentTimelineItem = { kind: "message"; message: ChatMessage } | SubAgentBlock;

function groupingKey(name: string): string {
  return name.trim().toLowerCase();
}

/** A start notice with a run record draws as its sub-agent row. */
export function groupSubAgentMessages(messages: ChatMessage[]): SubAgentTimelineItem[] {
  return messages.map((message) => {
    const record = message.role === "system" ? message.subAgentRun : undefined;
    return record
      ? { kind: "subAgent", key: `sa_${message.id}`, start: message, record }
      : { kind: "message", message };
  });
}

export type SubAgentBlockStatus = "running" | "completed" | "failed" | "interrupted";

export const SUB_AGENT_STATUS_LABEL: Record<SubAgentBlockStatus, string> = {
  running: uiText("subAgents.status.running"),
  completed: uiText("subAgents.status.completed"),
  failed: uiText("subAgents.status.failed"),
  interrupted: uiText("subAgents.status.interrupted")
};

/** How a run ended, in the short words the rows and the inspector use. */
export const SUB_AGENT_OUTCOME_LABEL: Record<SubAgentBlockStatus, string> = {
  running: uiText("subAgents.outcome.running"),
  completed: uiText("subAgents.outcome.completed"),
  failed: uiText("subAgents.outcome.failed"),
  interrupted: uiText("subAgents.outcome.interrupted")
};

/** Roster entry for a block's agent (case-insensitive name match, Swift). */
export function findSubAgent(name: string, active: SubAgentView[]): SubAgentView | undefined {
  const key = groupingKey(name);
  return active.find((agent) => groupingKey(agent.name) === key);
}

/** Type chrome: explore investigates read-only, general works with every tool. */
export const SUB_AGENT_TYPE_PRESENTATION: Record<SubAgentType, { label: string; glyph: string }> = {
  explore: { label: uiText("subAgents.type.explore"), glyph: "magnifying-glass" },
  general: { label: uiText("subAgents.type.general"), glyph: "wrench" }
};

export interface SubAgentRailStep {
  id: string;
  label: string;
  /** Runtime subtitle (path tail, query) when the step comes from the run record. */
  subtitle?: string;
  toolName?: string;
  icon?: PresentationIcon;
  phase: "running" | "completed" | "failed";
  /** Epoch ms the step started. */
  createdAt: number;
}

/** Runtime run record (`SubAgentRunPresentation`), validated. */
export interface SubAgentRunView {
  agentId: string;
  name: string;
  icon?: string;
  /** Tool call that started this run (`spawn_subagent`, or `subagent_task` on a resume); that call's rail row draws it. */
  spawnToolCallId?: string;
  /** The agent's final report, set when the run finished. */
  report?: string;
  /** Absent when the runtime does not know it. */
  agentType?: SubAgentType;
  /** Name of the agent file it runs as. */
  definition?: string;
  title: string;
  brief: string;
  status: SubAgentBlockStatus;
  startedAt: number;
  endedAt?: number;
  activity?: string;
  steps: SubAgentRailStep[];
  omittedSteps: number;
  turns?: number;
  usage?: { promptTokens?: number; completionTokens?: number; costUsd?: number };
}

const RUN_STATUSES: ReadonlySet<string> = new Set([
  "running",
  "completed",
  "failed",
  "interrupted"
]);
const STEP_PHASES: ReadonlySet<string> = new Set(["running", "completed", "failed"]);

function readRunStep(value: unknown): SubAgentRailStep | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || typeof value.title !== "string") return null;
  const phase =
    typeof value.phase === "string" && STEP_PHASES.has(value.phase) ? value.phase : "completed";
  const icon =
    typeof value.icon === "string" && (PRESENTATION_ICONS as readonly string[]).includes(value.icon)
      ? (value.icon as PresentationIcon)
      : "tool";
  const step: SubAgentRailStep = {
    id: value.id,
    label: value.title,
    icon,
    phase: phase as SubAgentRailStep["phase"],
    createdAt: typeof value.startedAt === "number" ? value.startedAt : 0
  };
  if (typeof value.subtitle === "string" && value.subtitle) step.subtitle = value.subtitle;
  if (typeof value.toolName === "string") step.toolName = value.toolName;
  return step;
}

/** Decode `StoreMessage.subAgentRun`; malformed records drop (the notice text stays). */
export function readSubAgentRun(value: unknown): SubAgentRunView | null {
  if (!isRecord(value)) return null;
  if (typeof value.agentId !== "string" || typeof value.name !== "string") return null;
  if (typeof value.status !== "string" || !RUN_STATUSES.has(value.status)) return null;
  if (!Array.isArray(value.steps)) return null;
  const run: SubAgentRunView = {
    agentId: value.agentId,
    name: value.name,
    title: typeof value.title === "string" ? value.title : "",
    brief: typeof value.brief === "string" ? value.brief : "",
    status: value.status as SubAgentBlockStatus,
    startedAt: typeof value.startedAt === "number" ? value.startedAt : 0,
    steps: value.steps.flatMap((step) => readRunStep(step) ?? []),
    omittedSteps: typeof value.omittedSteps === "number" ? value.omittedSteps : 0
  };
  if (value.agentType === "explore" || value.agentType === "general") {
    run.agentType = value.agentType;
  }
  if (typeof value.definition === "string" && value.definition) run.definition = value.definition;
  if (typeof value.icon === "string" && value.icon.length > 0) run.icon = value.icon;
  if (typeof value.spawnToolCallId === "string" && value.spawnToolCallId.length > 0) {
    run.spawnToolCallId = value.spawnToolCallId;
  }
  if (typeof value.report === "string" && value.report.trim().length > 0) {
    run.report = value.report;
  }
  if (typeof value.endedAt === "number") run.endedAt = value.endedAt;
  if (typeof value.activity === "string" && value.activity) run.activity = value.activity;
  if (typeof value.turns === "number") run.turns = value.turns;
  if (isRecord(value.usage)) {
    const usage: NonNullable<SubAgentRunView["usage"]> = {};
    for (const key of ["promptTokens", "completionTokens", "costUsd"] as const) {
      const n = value.usage[key];
      if (typeof n === "number" && Number.isFinite(n)) usage[key] = n;
    }
    if (Object.keys(usage).length > 0) run.usage = usage;
  }
  return run;
}

/**
 * One run as the row and its detail dialog show it (Swift
 * `SubAgentRunDisplay`).
 */
export interface SubAgentRowModel {
  /** Runtime id of the agent. */
  agentId: string;
  /** Drink key of the agent's icon. */
  icon: string | undefined;
  /** The agent's final report; null until it finished with one. */
  report: string | null;
  /** Goal preview, else the agent name. */
  title: string;
  /** Full brief for the dialog. */
  brief: string;
  agentType: SubAgentType | undefined;
  definition?: string | undefined;
  status: SubAgentBlockStatus;
  /** Row line while running: the run's activity, else its last step. */
  activityLine: string | null;
  rail: SubAgentRailStep[];
  /** Steps the runtime dropped past its cap. */
  omittedSteps: number;
  /** Dialog: activity no step shows yet. */
  pendingLabel: string | null;
  startedAt: number;
  /** End stamp; null while running. */
  endedAt: number | null;
  /** Host-reported prompt + completion tokens of the run. */
  tokens: number | null;
}

/** `42s`, `3m 05s`, `1h 02m` from epoch-millisecond stamps. */
export function subAgentElapsedLabel(startMs: number, endMs: number): string {
  const seconds = Math.max(0, Math.round((endMs - startMs) / 1000));
  const pad = (value: number): string => String(value).padStart(2, "0");
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${pad(seconds % 60)}s`;
  return `${Math.floor(seconds / 3600)}h ${pad(Math.floor((seconds % 3600) / 60))}m`;
}

export function subAgentStepCountLabel(count: number): string {
  return uiText("subAgents.steps", { count });
}

/** `12.4k`, `2.8M`. Swift twin: `ContextUsagePresentation.compactTokens`. */
function compactTokens(tokens: number): string {
  // 999,950 is where one decimal would round up to "1000.0k".
  if (tokens >= 999_950) return `${(tokens / 1_000_000).toFixed(1)}M`;
  return tokens < 1000 ? String(tokens) : `${(tokens / 1000).toFixed(1)}k`;
}

/** `12.4k tokens` from the run's reported usage. */
export function subAgentTokensLabel(tokens: number | null): string | null {
  if (!tokens || tokens <= 0) return null;
  return `${compactTokens(tokens)} tokens`;
}

/** Swift `subAgentRunDisplay`: the run record as the row shows it. */
export function buildSubAgentRowModel(
  record: SubAgentRunView,
  roster?: SubAgentView
): SubAgentRowModel {
  const running = record.status === "running";
  const lastLabel = record.steps[record.steps.length - 1]?.label ?? null;
  const activity = running ? (record.activity ?? lastLabel ?? uiText("subAgents.starting")) : null;
  const shownByStep = record.steps.some(
    (step) => step.phase === "running" && step.label === activity
  );
  const tokens = (record.usage?.promptTokens ?? 0) + (record.usage?.completionTokens ?? 0);
  return {
    agentId: record.agentId,
    icon: record.icon ?? roster?.icon,
    report: record.report ?? null,
    title: subAgentGoalPreview(record.title) || record.name,
    brief: record.brief,
    agentType: record.agentType,
    definition: record.definition,
    status: record.status,
    activityLine: activity,
    rail: record.steps,
    omittedSteps: record.omittedSteps,
    pendingLabel: running && activity && !shownByStep && activity !== lastLabel ? activity : null,
    startedAt: record.startedAt,
    endedAt: record.endedAt ?? null,
    tokens: tokens > 0 ? tokens : null
  };
}

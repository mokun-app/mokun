/**
 * Sub-agent projection — mirrors Swift `SubAgentSupport.swift`, the sub-agent
 * branch of `groupMessages` (`ChatMessageGrouping.swift`) and the rail helpers
 * in `SubAgentViews.swift`.
 *
 * Runtime owners: `activeSubAgents` (`SubAgentInfo[]` in
 * `agent/store/agent-store-types.ts`, patched as a scalar) carries the live roster
 * and `currentAction`; the transcript carries each run as one `system`
 * start notice with the run record (`StoreMessage.subAgentRun`,
 * `presentation/sub-agent-run.ts`): status, steps, activity. The record marks
 * the start and drives the row and dialog. Sessions written before it carry
 * text notices instead, parsed below as the fallback only:
 *   `▶ Sub-agent started: <name>[ — <goal>]`
 *   `▸ [<name>]: <tool progress>`
 *   `✓ Sub-agent completed[: <name>]` / `✗ … failed` / `⚠ … interrupted`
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

export type SubAgentLifecycleKind = "started" | "completed" | "failed" | "interrupted";

export interface SubAgentLifecycleNotice {
  kind: SubAgentLifecycleKind;
  name: string;
  /** Present on start notices when the bridge includes the spawn goal. */
  goal?: string;
}

const LIFECYCLE_PREFIXES: ReadonlyArray<[string, SubAgentLifecycleKind]> = [
  ["▶ Sub-agent started:", "started"],
  ["✓ Sub-agent completed:", "completed"],
  ["✗ Sub-agent failed:", "failed"],
  ["⚠ Sub-agent interrupted:", "interrupted"],
  // Legacy: "▶ Sub-agent [Name]" / "▶ Sub-agent Name …"
  ["▶ Sub-agent", "started"]
];

export function parseSubAgentLifecycleNotice(text: string): SubAgentLifecycleNotice | null {
  const trimmed = text.trim();
  const match = LIFECYCLE_PREFIXES.find(([prefix]) => trimmed.startsWith(prefix));
  if (!match) return null;
  const [prefix, kind] = match;
  const body = trimmed.slice(prefix.length).trim();
  if (!body) return null;

  if (body.startsWith("[")) {
    const end = body.indexOf("]");
    if (end > 0) {
      const name = body.slice(1, end).trim();
      return name ? { kind, name } : null;
    }
  }
  const sep = body.indexOf(" — ");
  if (sep >= 0) {
    const name = body.slice(0, sep).trim();
    const goal = body.slice(sep + 3).trim();
    if (!name) return null;
    return goal ? { kind, name, goal } : { kind, name };
  }
  return { kind, name: body };
}

/** `▸ [Name]: content` progress rows streamed from a running sub-agent. */
export function parseSubAgentContent(text: string): { name: string; content: string } | null {
  if (!text.startsWith("▸ [")) return null;
  const end = text.indexOf("]");
  if (end <= 3) return null;
  if (!text.slice(end + 1).startsWith(": ")) return null;
  return { name: text.slice(3, end), content: text.slice(end + 3).trim() };
}

const TOOL_NAME_RE = /^[a-z][a-z0-9]+(_[a-z0-9]+)+$/;

/** Bridge progress labels look like `workspace_create(path/to/file)`. */
export function parseSubAgentToolProgress(
  text: string
): { toolName: string; detail?: string } | null {
  const trimmed = text.trim();
  const open = trimmed.indexOf("(");
  const close = trimmed.lastIndexOf(")");
  if (open < 0 || close < open) {
    return TOOL_NAME_RE.test(trimmed) ? { toolName: trimmed } : null;
  }
  const toolName = trimmed.slice(0, open);
  if (!TOOL_NAME_RE.test(toolName)) return null;
  const detail = trimmed.slice(open + 1, close).trim();
  return detail ? { toolName, detail } : { toolName };
}

function lastPathComponent(path: string): string {
  const parts = path.split(/[\\/]/).filter((part) => part.length > 0);
  return parts[parts.length - 1] ?? "";
}

/**
 * One expand-rail line. The wire carries only the tool name and argument, so
 * the rail shows those verbatim (file arguments shortened to the basename)
 * rather than growing a client-side verb table.
 */
export function parseSubAgentRailStep(text: string): { label: string; toolName?: string } {
  const body = (parseSubAgentContent(text)?.content ?? text).trim();
  const progress = parseSubAgentToolProgress(body);
  if (!progress) return { label: body };
  if (!progress.detail || progress.detail === "." || progress.detail === "./") {
    return { label: progress.toolName, toolName: progress.toolName };
  }
  const short = lastPathComponent(progress.detail);
  return {
    label: `${progress.toolName} ${short || progress.detail}`,
    toolName: progress.toolName
  };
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
  name: string;
  start: ChatMessage;
  content: ChatMessage[];
  end: ChatMessage | null;
}

export type SubAgentTimelineItem = { kind: "message"; message: ChatMessage } | SubAgentBlock;

function groupingKey(name: string): string {
  return name.trim().toLowerCase();
}

function isNotice(message: ChatMessage): boolean {
  return message.role === "system";
}

/**
 * Agent name when `message` opens a sub-agent run (Swift
 * `subAgentRunStartName`). The runtime run record marks a start; the
 * `▶ Sub-agent` text is read only for transcripts written before the record
 * existed, so the start line's wording can change (or be localized).
 */
export function subAgentRunStartName(message: ChatMessage): string | null {
  if (!isNotice(message)) return null;
  if (message.subAgentRun) return message.subAgentRun.name;
  const notice = parseSubAgentLifecycleNotice(message.text);
  return notice?.kind === "started" ? notice.name : null;
}

/**
 * Fold sub-agent notices into accordion blocks (Swift `groupMessages`).
 * Progress and end rows are collected per agent name so parallel agents keep
 * their own rails, but a row is only claimed when a start notice consumes it:
 * a transcript window that opens after the start leaves them as plain rows
 * instead of dropping them. A rerun's rows never leak into an earlier run.
 */
export function groupSubAgentMessages(messages: ChatMessage[]): SubAgentTimelineItem[] {
  const progressByAgent = new Map<string, ChatMessage[]>();
  const endsByAgent = new Map<string, ChatMessage[]>();
  const push = (map: Map<string, ChatMessage[]>, key: string, message: ChatMessage): void => {
    const list = map.get(key);
    if (list) list.push(message);
    else map.set(key, [message]);
  };
  for (const message of messages) {
    if (!isNotice(message)) continue;
    const progress = parseSubAgentContent(message.text);
    if (progress) {
      push(progressByAgent, groupingKey(progress.name), message);
      continue;
    }
    const notice = parseSubAgentLifecycleNotice(message.text);
    if (notice && notice.kind !== "started") push(endsByAgent, groupingKey(notice.name), message);
  }

  const claimed = new Set<string>();
  const items: SubAgentTimelineItem[] = [];
  for (const message of messages) {
    if (claimed.has(message.id)) continue;
    const startName = subAgentRunStartName(message);
    if (startName === null) {
      items.push({ kind: "message", message });
      continue;
    }
    const key = groupingKey(startName);
    const ends = (endsByAgent.get(key) ?? []).filter((end) => end.order > message.order);
    const end = ends.reduce<ChatMessage | null>(
      (first, candidate) => (first === null || candidate.order < first.order ? candidate : first),
      null
    );
    const endOrder = end?.order ?? Number.POSITIVE_INFINITY;
    const content = (progressByAgent.get(key) ?? []).filter(
      (row) => row.order > message.order && row.order < endOrder && !claimed.has(row.id)
    );
    for (const row of content) claimed.add(row.id);
    if (end) {
      claimed.add(end.id);
      endsByAgent.set(
        key,
        (endsByAgent.get(key) ?? []).filter((candidate) => candidate.id !== end.id)
      );
    }
    items.push({
      kind: "subAgent",
      key: `sa_${message.id}`,
      name: startName,
      start: message,
      content,
      end
    });
  }
  return items;
}

export type SubAgentBlockStatus = "running" | "completed" | "failed" | "interrupted";

export function subAgentBlockStatus(block: SubAgentBlock): SubAgentBlockStatus {
  if (!block.end) return "running";
  const kind = parseSubAgentLifecycleNotice(block.end.text)?.kind;
  if (kind === "failed") return "failed";
  if (kind === "interrupted") return "interrupted";
  return "completed";
}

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

/** Live `currentAction` for a block's agent. */
export function liveActionForSubAgent(name: string, active: SubAgentView[]): string | undefined {
  return findSubAgent(name, active)?.currentAction;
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
  agentType: SubAgentType;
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
    agentType: value.agentType === "explore" ? "explore" : "general",
    title: typeof value.title === "string" ? value.title : "",
    brief: typeof value.brief === "string" ? value.brief : "",
    status: value.status as SubAgentBlockStatus,
    startedAt: typeof value.startedAt === "number" ? value.startedAt : 0,
    steps: value.steps.flatMap((step) => readRunStep(step) ?? []),
    omittedSteps: typeof value.omittedSteps === "number" ? value.omittedSteps : 0
  };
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
  /** Runtime id of the agent (run record, else the live roster); null for legacy notices. */
  agentId: string | null;
  /** Drink key of the agent's icon. */
  icon: string | undefined;
  /** The agent's final report; null until it finished with one. */
  report: string | null;
  /** Goal preview, else the agent name. */
  title: string;
  /** Full brief for the dialog. */
  brief: string;
  /** Agent type when known (run record, else the live roster). */
  agentType: SubAgentType | null;
  status: SubAgentBlockStatus;
  /** Row line while running: the live action, else the last step. */
  activityLine: string | null;
  rail: SubAgentRailStep[];
  /** Steps the runtime dropped past its cap. */
  omittedSteps: number;
  /** Dialog: activity no step shows yet (prose, or a legacy live action). */
  pendingLabel: string | null;
  startedAt: number;
  /** End stamp; null while running. */
  endedAt: number | null;
  /** Host-reported prompt + completion tokens of the run. */
  tokens: number | null;
}

/**
 * Live `currentAction` as one line: a tool stub (`workspace_read…`) or call
 * (`workspace_read(a/b.ts)`) reads like a rail step; prose stays prose.
 */
export function subAgentLiveActionLabel(action: string | undefined): string | null {
  let text = action?.trim() ?? "";
  for (const suffix of ["…", "..."]) {
    if (text.endsWith(suffix)) text = text.slice(0, -suffix.length).trim();
  }
  if (!text) return null;
  if (parseSubAgentToolProgress(text)) return parseSubAgentRailStep(text).label;
  return subAgentGoalPreview(text);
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

/** `12.4k tokens` from the run's reported usage. */
export function subAgentTokensLabel(tokens: number | null): string | null {
  if (!tokens || tokens <= 0) return null;
  return tokens < 1000 ? `${tokens} tokens` : `${(tokens / 1000).toFixed(1)}k tokens`;
}

/** Swift `subAgentRunDisplay`: the run record first, progress notices as fallback. */
export function buildSubAgentRowModel(
  block: SubAgentBlock,
  liveAction?: string,
  roster?: SubAgentView
): SubAgentRowModel {
  const record = block.start.subAgentRun ?? null;
  if (record) {
    const running = record.status === "running";
    const lastLabel = record.steps[record.steps.length - 1]?.label ?? null;
    const activity = running
      ? (record.activity ?? lastLabel ?? uiText("subAgents.starting"))
      : null;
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

  const status = subAgentBlockStatus(block);
  const running = status === "running";
  const noticeGoal = parseSubAgentLifecycleNotice(block.start.text)?.goal ?? "";
  const goal = subAgentGoalPreview(noticeGoal);
  const rail: SubAgentRailStep[] = block.content.map((message) => ({
    id: message.id,
    createdAt: message.createdAt,
    phase: "completed",
    ...parseSubAgentRailStep(message.text)
  }));
  const lastLabel = rail[rail.length - 1]?.label;
  const live = running ? subAgentLiveActionLabel(liveAction) : null;
  const rosterGoal = roster?.goal.trim() ?? "";
  return {
    agentId: roster?.id ?? null,
    icon: roster?.icon,
    report: null,
    title: goal || block.name,
    brief: rosterGoal && rosterGoal !== "(goal unavailable)" ? rosterGoal : noticeGoal,
    agentType: roster?.type ?? null,
    status,
    activityLine: running ? (live ?? lastLabel ?? uiText("subAgents.starting")) : null,
    rail,
    omittedSteps: 0,
    // Compared against the humanized rail label: the raw call never matched,
    // which hung a duplicate raw row under every running agent.
    pendingLabel: running
      ? live && live !== lastLabel
        ? live
        : rail.length === 0
          ? uiText("subAgents.starting")
          : null
      : null,
    startedAt: block.start.createdAt,
    endedAt: block.end?.createdAt ?? null,
    tokens: null
  };
}

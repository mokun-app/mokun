/**
 * Agents projection — the runtime's agent routes
 * (`packages/runtime/src/agent/agent-runs/agents-wire.ts`: `listAgents`, `listAgentRuns`,
 * `getAgentsStatus`, `getModelServingSlots`) decoded tolerantly. The runtime
 * owns definitions, schedules and runs; the client only displays and edits.
 * Unknown fields are ignored and a malformed entry is dropped, never the list.
 */

import {
  readGrantSuggestions,
  readTriggerSummaries,
  readWouldDo,
  type GrantSuggestionView,
  type WouldDoView
} from "./agent-dry-run.js";
import type { DryRunAskView } from "./agent-dry-run.js";
import { readPending, type AgentPendingView } from "./agent-pending.js";
import { readDidNotRun, type AgentDidNotRunView, type AgentRunEndView } from "./agent-run-facts.js";
import { EMPTY_AGENT_TRAY, type AgentTrayView } from "./agent-tray.js";
import { readRowStatus, type AgentRowStatus } from "./agent-row-status.js";
import { isRecord } from "./is-record.js";

export { readAgentsStatus } from "./agent-status-read.js";
export { pendingOf, type AgentPendingView } from "./agent-pending.js";
export { didNotRunOf, type AgentDidNotRunView, type AgentRunEndView } from "./agent-run-facts.js";
export { readModelServing, type ModelServingView, type ServingLocality } from "./model-serving.js";

export type AgentScheduleEvery = "hour" | "day" | "weekday" | "week" | "once" | "cron";
export type AgentWeekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

/** Monday first: the order a week picker reads. */
export const AGENT_WEEKDAYS: readonly AgentWeekday[] = [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun"
];

export interface AgentScheduleTrigger {
  kind: "schedule";
  every: AgentScheduleEvery;
  /** Local "HH:MM"; a local "YYYY-MM-DDTHH:MM" for `once`; empty for `cron`. */
  at: string;
  /** Five-field expression, only with `every: "cron"`. */
  cron?: string;
  /** Whole hours 1..23, only with `every: "hour"`. */
  hours?: number;
  /** Only with `every: "week"`. */
  days?: AgentWeekday[];
}

export interface AgentFolderTrigger {
  kind: "folder";
  path: string;
  pattern?: string;
  recursive?: boolean;
}

/**
 * A trigger entry this client does not know (a newer kind, an `every` value
 * it has no form for, a damaged entry). It is kept as the file has it, shown
 * as unsupported and written back verbatim, never dropped on save.
 */
export interface AgentOpaqueTrigger {
  kind: "opaque";
  raw: unknown;
}

export type AgentTrigger = AgentScheduleTrigger | AgentFolderTrigger | AgentOpaqueTrigger;

/** Consent state of a project or imported definition (`trust` of `listAgents`). */
export type AgentTrust = "trusted" | "untrusted" | "changed";

export interface AgentModelRef {
  provider: string;
  id: string;
}

export type AgentRunStatus =
  | "running"
  | "waiting"
  | "completed"
  | "failed"
  | "cancelled"
  | "skipped"
  /** The preflight failed: no chat. */
  | "blocked"
  /** A status this client does not know: shown neutrally, never dropped. */
  | "unknown";

export type AgentNotifyMode = "always" | "when_result" | "never";

/** A fact that stopped an unattended start; `code` is a runtime code, `subject` the model, server or folder. */
export interface AgentDiagnostic {
  code: string;
  subject: string;
  /** The runtime's sentence for it. */
  text: string;
}

/** A run as `listAgentRuns` and `listAgentInbox` list it. */
export interface AgentRunView {
  sessionId: string;
  /** A chat exists for this record (the wire says; absent from an older runtime). */
  hasChat?: boolean;
  agent: string;
  trigger: string;
  status: AgentRunStatus;
  startedAt: number;
  endedAt?: number;
  openedAt?: number;
  scheduledFor?: string;
  /** Why the run did not go well, in the runtime's words. */
  reasonText?: string;
  /** Ended on "nothing new": no notification, never unread. */
  quiet: boolean;
  /** A skipped record stands for this many identical skips in a row (absent = one). */
  skipCount?: number;
  notifyMode?: AgentNotifyMode;
  /** Library ref of the file the answer was delivered to. */
  deliveredFile?: string;
  /** Grant rules that allowed a call of this run. */
  usedGrants?: string[];
  /** A dry run: write- and delete-class tools were not run. */
  dryRun?: boolean;
  /** Dry run: what the agent would have done, in order. */
  wouldDo?: WouldDoView[];
  /** Dry run: rules that cover what the run used and the agent's grants do not. */
  neededGrants?: string[];
  /** Inbox rows only. */
  title?: string;
  projectId?: string;
  unread?: boolean;
  problem?: boolean;
}

export interface AgentLastRun {
  sessionId: string;
  status: AgentRunStatus;
  startedAt: number;
}

/** A grant rule with the words a person reads for it. */
export interface AgentGrantLabel {
  rule: string;
  label: string;
}

export interface AgentView {
  name: string;
  title: string;
  description: string;
  /** The instructions (file body). */
  prompt: string;
  /** `project`, `user`, or an import source (read-only). */
  source: string;
  readOnly: boolean;
  tools: string[];
  model?: AgentModelRef;
  thinking?: string;
  triggers: AgentTrigger[];
  grants: string[];
  /** Labels of `grants` (`grantLabels` of the wire); a rule without one reads as itself. */
  grantLabels: AgentGrantLabel[];
  /** Grant rule -> epoch ms of the latest run that used it; a grant no run used has no entry. */
  grantLastUsedAt?: Record<string, number>;
  /** Broader read rules the user's repeated allowed reads suggest. */
  grantSuggestions?: GrantSuggestionView[];
  /** The runtime's one-line wording of each of `triggers`, in order, in the language asked for. */
  triggerSummaries?: string[];
  /** `notify` as the file writes it (`mode`, else the legacy `done`); absent = the start kind's default. */
  notifyWritten?: AgentNotifyMode;
  /** Effective notification mode: `always`, `when_result` or `never`. */
  notifyMode: AgentNotifyMode;
  /** The agent's own pause. */
  paused: boolean;
  /** The chat project the agent was listed under (an app-wide agent: the one it was resolved in). */
  projectId?: string;
  /** The project its runs, instructions and memory belong to; null = none (the chats without a project). */
  homeProjectId?: string | null;
  homeProjectName?: string | null;
  /** Its `@` handle also works in the chats of other projects; only an agent with no home project can be. */
  callable?: boolean;
  /** ISO time of the next scheduled run. */
  nextRunAt?: string;
  lastRun?: AgentLastRun;
  waiting: boolean;
  /** The one status the row shows, ranked by the runtime, and its name. */
  status: AgentRowStatus;
  statusLabel: string;
  /** `same`: every run lands in one persistent chat; absent = a chat per run. */
  session?: "new" | "same";
  /** Indices (into `triggers`) of `once` triggers that already fired. */
  doneTriggers?: number[];
  /** Where the answer goes besides the chat (`file`). */
  deliver?: string[];
  /** Ids of the installed skills every run loads; absent = none. */
  skills?: string[];
  /** The Ablauf (browser flow) a run replays first; absent = none. */
  workflow?: string;
  /** `script`: the run executes `script` in the sandbox, no model; absent = a normal agent. */
  mode?: "script";
  script?: string;
  /** What the last preflight found wrong under the current definition. */
  diagnostics?: AgentDiagnostic[];
  /** Consent to the file's powers; absent when it holds none or is app-wide. Anything but `trusted` blocks them. */
  trust?: AgentTrust;
  /** Digest of those powers: echoed to `trustAgentDefinition`, and the key of a remembered link consent. */
  trustDigest?: string;
  /** The latest occurrence that did not run, while no later run happened. */
  didNotRun?: AgentDidNotRunView;
  /** Triggers that fired and wait to start. */
  pending?: AgentPendingView[];
  /** Script agents: the SAVED script is covered by the SAVED grants (the runtime's verdict). */
  scriptGranted?: boolean;
}

export interface AgentListing {
  /** The project on screen the listing was read for; null for the code runtime and for `all`. */
  projectId: string | null;
  /** The automations of every project (`allProjects`), each with its home. */
  all?: true;
  agents: AgentView[];
}

export interface AgentWaitingView {
  sessionId: string;
  agent: string;
  title: string;
  projectId: string;
  toolName?: string;
  /** `toolName` as a person reads it. */
  toolLabel?: string;
  reason?: string;
  /** The rule "Always allow" adds to the agent's grants. */
  rememberRule?: string;
  /** `toolCallId` of the pending ask: an answer must echo it, else the runtime refuses it as stale. */
  askId?: string;
  /** A dry run's question about one MCP tool: two answers, run it for real or skip it. */
  dryRun?: DryRunAskView;
}

export interface AgentNextRunView {
  agent: string;
  title: string;
  projectId: string;
  nextRunAt: string;
}

/** One agent of the visible scopes (the menu lists each with Run now). */
export interface AgentStatusEntryView {
  name: string;
  title: string;
  projectId: string;
  nextRunAt?: string;
  paused: boolean;
  diagnostics?: AgentDiagnostic[];
  trust?: AgentTrust;
  pending?: AgentPendingView[];
  /** Effective notification mode as the runtime computes it. */
  notifyMode?: AgentNotifyMode;
  didNotRun?: AgentDidNotRunView;
}

/** A trigger that cannot fire right now (a watcher that broke, a folder that is gone), in the runtime's words. */
export interface AgentTriggerDiagnosticView {
  agent: string;
  title: string;
  projectId: string;
  message: string;
}

export interface AgentsStatusView {
  tray: AgentTrayView;
  waiting: AgentWaitingView[];
  /** Finished unattended runs the user has not opened. */
  unreadCount: number;
  /** Global pause of schedule and folder starts. */
  paused: boolean;
  nextRuns: AgentNextRunView[];
  agents: AgentStatusEntryView[];
  keepAlive: boolean;
  /** Set by a code runtime: the workspace whose agents it serves (keep it alive while `keepAlive`). */
  workspace?: string;
  /** Triggers that cannot fire; empty when every trigger works. */
  triggerDiagnostics: AgentTriggerDiagnosticView[];
  /** The latest settled unattended runs of this runtime, newest first; each says whether it notifies. */
  recentEnds: AgentRunEndView[];
}

export const EMPTY_AGENTS_STATUS: AgentsStatusView = {
  tray: EMPTY_AGENT_TRAY,
  waiting: [],
  unreadCount: 0,
  paused: false,
  nextRuns: [],
  agents: [],
  keepAlive: false,
  triggerDiagnostics: [],
  recentEnds: []
};

const RUN_STATUSES: ReadonlySet<string> = new Set([
  "running",
  "waiting",
  "completed",
  "failed",
  "cancelled",
  "skipped",
  "blocked"
]);
const NOTIFY_MODES: ReadonlySet<string> = new Set(["always", "when_result", "never"]);
const EVERY: ReadonlySet<string> = new Set(["hour", "day", "weekday", "week", "once", "cron"]);
const ONCE_AT = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;
const AT = /^([01]\d|2[0-3]):[0-5]\d$/;

export function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

export function readTrigger(value: unknown): AgentTrigger | null {
  if (!isRecord(value)) return null;
  if (value.kind === "folder") {
    const path = text(value.path);
    if (!path) return null;
    const pattern = text(value.pattern);
    return {
      kind: "folder",
      path,
      ...(pattern ? { pattern } : {}),
      ...(typeof value.recursive === "boolean" ? { recursive: value.recursive } : {})
    };
  }
  if (value.kind !== "schedule") return null;
  if (typeof value.every !== "string" || !EVERY.has(value.every)) return null;
  const cron = value.every === "cron" ? text(value.cron) : undefined;
  if (value.every === "cron" && !cron) return null;
  const at = value.every === "cron" ? "" : value.at;
  const clock = value.every === "once" ? ONCE_AT : AT;
  if (typeof at !== "string" || (value.every !== "cron" && !clock.test(at))) return null;
  const days = Array.isArray(value.days)
    ? AGENT_WEEKDAYS.filter((day) => (value.days as unknown[]).includes(day))
    : [];
  return {
    kind: "schedule",
    every: value.every as AgentScheduleEvery,
    at,
    ...(cron ? { cron } : {}),
    ...(typeof value.hours === "number" && Number.isInteger(value.hours)
      ? { hours: value.hours }
      : {}),
    ...(days.length > 0 ? { days } : {})
  };
}

/** A trigger entry of a saved definition: a known one decoded, any other kept as an opaque pass-through. */
export function readWireTrigger(value: unknown): AgentTrigger {
  return readTrigger(value) ?? { kind: "opaque", raw: value };
}

const TRUST_STATES: ReadonlySet<string> = new Set(["trusted", "untrusted", "changed"]);

export function readTrust(value: unknown): AgentTrust | undefined {
  return typeof value === "string" && TRUST_STATES.has(value) ? (value as AgentTrust) : undefined;
}

export function readStrings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

export function readNotifyMode(value: unknown): AgentNotifyMode | undefined {
  return typeof value === "string" && NOTIFY_MODES.has(value)
    ? (value as AgentNotifyMode)
    : undefined;
}

function readGrantLabels(value: unknown): AgentGrantLabel[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const rule = text(entry.rule);
    const label = text(entry.label);
    return rule && label ? [{ rule, label }] : [];
  });
}

/** `notify` as written: the mode, else the legacy `done` flag. */
function readWrittenNotify(notify: Record<string, unknown> | null): AgentNotifyMode | undefined {
  if (!notify) return undefined;
  const mode = readNotifyMode(notify.mode);
  if (mode) return mode;
  return typeof notify.done === "boolean" ? (notify.done ? "always" : "never") : undefined;
}

export function readDiagnostics(value: unknown): AgentDiagnostic[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const code = text(entry.code);
    if (!code) return [];
    const subject = typeof entry.subject === "string" ? entry.subject : "";
    return [{ code, subject, text: typeof entry.text === "string" ? entry.text : "" }];
  });
}

function readIndices(value: unknown): number[] {
  return Array.isArray(value)
    ? value.filter((n): n is number => Number.isInteger(n) && (n as number) >= 0)
    : [];
}

/** A wire status; one this client does not know reads as `unknown` (neutral), never as a reason to drop the record. */
export function readRunStatus(value: unknown): AgentRunStatus {
  return typeof value === "string" && RUN_STATUSES.has(value)
    ? (value as AgentRunStatus)
    : "unknown";
}

function readLastRun(value: unknown): AgentLastRun | undefined {
  if (!isRecord(value) || typeof value.sessionId !== "string") return undefined;
  if (typeof value.startedAt !== "number") return undefined;
  return {
    sessionId: value.sessionId,
    status: readRunStatus(value.status),
    startedAt: value.startedAt
  };
}

const didNotRunField = (value: unknown): { didNotRun?: AgentDidNotRunView } => {
  const didNotRun = readDidNotRun(value);
  return didNotRun ? { didNotRun } : {};
};

export function readAgent(value: unknown): AgentView | null {
  if (!isRecord(value)) return null;
  const name = text(value.name);
  if (!name) return null;
  const model = isRecord(value.model) ? value.model : null;
  const provider = model ? text(model.provider) : undefined;
  const modelId = model ? text(model.id) : undefined;
  const thinking = text(value.thinking);
  const notify = isRecord(value.notify) ? value.notify : null;
  const lastRun = readLastRun(value.lastRun);
  const written = readWrittenNotify(notify);
  return {
    name,
    title: text(value.title) ?? name,
    description: typeof value.description === "string" ? value.description : "",
    prompt: typeof value.prompt === "string" ? value.prompt : "",
    source: typeof value.source === "string" ? value.source : "",
    readOnly: value.readOnly === true,
    tools: readStrings(value.tools),
    ...(provider && modelId ? { model: { provider, id: modelId } } : {}),
    ...(thinking ? { thinking } : {}),
    // Every entry stays, in wire order: `doneTriggers` and `triggerSummaries` index this array.
    triggers: (Array.isArray(value.triggers) ? value.triggers : []).map(readWireTrigger),
    grants: readStrings(value.grants),
    grantLabels: readGrantLabels(value.grantLabels),
    ...(readGrantSuggestions(value.grantSuggestions).length > 0
      ? { grantSuggestions: readGrantSuggestions(value.grantSuggestions) }
      : {}),
    ...(readTriggerSummaries(value.triggers).some(Boolean)
      ? { triggerSummaries: readTriggerSummaries(value.triggers) }
      : {}),
    ...(Object.keys(readGrantUse(value.grantLastUsedAt)).length > 0
      ? { grantLastUsedAt: readGrantUse(value.grantLastUsedAt) }
      : {}),
    ...(written ? { notifyWritten: written } : {}),
    notifyMode: readNotifyMode(value.notifyMode) ?? readNotifyMode(notify?.mode) ?? "always",
    paused: value.paused === true,
    ...(text(value.projectId) ? { projectId: value.projectId as string } : {}),
    homeProjectId: text(value.homeProjectId) ?? null,
    homeProjectName: text(value.homeProjectName) ?? null,
    callable: value.callable === true,
    ...(text(value.nextRunAt) ? { nextRunAt: value.nextRunAt as string } : {}),
    ...(lastRun ? { lastRun } : {}),
    waiting: value.waiting === true,
    status: readRowStatus(value.status),
    statusLabel: text(value.statusLabel) ?? "",
    ...(readIndices(value.doneTriggers).length > 0
      ? { doneTriggers: readIndices(value.doneTriggers) }
      : {}),
    ...(value.mode === "script" && text(value.script)
      ? { mode: "script" as const, script: value.script as string }
      : {}),
    ...(value.session === "same" ? { session: "same" as const } : {}),
    ...(readStrings(value.deliver).length > 0 ? { deliver: readStrings(value.deliver) } : {}),
    ...(readStrings(value.skills).length > 0 ? { skills: readStrings(value.skills) } : {}),
    ...(text(value.workflow) ? { workflow: value.workflow as string } : {}),
    ...(readDiagnostics(value.diagnostics).length > 0
      ? { diagnostics: readDiagnostics(value.diagnostics) }
      : {}),
    ...(readTrust(value.trust) ? { trust: readTrust(value.trust) as AgentTrust } : {}),
    ...(text(value.trustDigest) ? { trustDigest: value.trustDigest as string } : {}),
    ...didNotRunField(value.didNotRun),
    ...(readPending(value.pending).length > 0 ? { pending: readPending(value.pending) } : {}),
    ...(typeof value.scriptGranted === "boolean" ? { scriptGranted: value.scriptGranted } : {})
  };
}

/** An agent's identity in a listing of several projects: the same handle may exist in two homes. */
export function agentKey(agent: Pick<AgentView, "name" | "source" | "homeProjectId">): string {
  return `${agent.homeProjectId ?? ""}|${agent.source}|${agent.name}`;
}

/** A `listAgents` result; null for a failure or a malformed payload. */
export function readAgentListing(result: unknown): AgentListing | null {
  if (!isRecord(result) || result.success !== true || !Array.isArray(result.agents)) return null;
  return {
    projectId: typeof result.projectId === "string" && result.projectId ? result.projectId : null,
    agents: result.agents.map(readAgent).filter((agent): agent is AgentView => agent !== null)
  };
}

/** One run of a `listAgentRuns` / `listAgentInbox` result; null when malformed. */
export function readAgentRun(value: unknown): AgentRunView | null {
  if (!isRecord(value)) return null;
  if (typeof value.sessionId !== "string" || typeof value.agent !== "string") return null;
  if (typeof value.startedAt !== "number") return null;
  const notifyMode = readNotifyMode(value.notifyMode);
  return {
    sessionId: value.sessionId,
    ...(typeof value.hasChat === "boolean" ? { hasChat: value.hasChat } : {}),
    agent: value.agent,
    trigger: typeof value.trigger === "string" ? value.trigger : "",
    status: readRunStatus(value.status),
    startedAt: value.startedAt,
    ...(typeof value.endedAt === "number" ? { endedAt: value.endedAt } : {}),
    ...(typeof value.openedAt === "number" ? { openedAt: value.openedAt } : {}),
    ...(text(value.scheduledFor) ? { scheduledFor: value.scheduledFor as string } : {}),
    ...(text(value.reasonText) ? { reasonText: value.reasonText as string } : {}),
    quiet: value.quiet === true,
    ...(typeof value.skipCount === "number" && value.skipCount > 1
      ? { skipCount: Math.floor(value.skipCount) }
      : {}),
    ...(notifyMode ? { notifyMode } : {}),
    ...(text(value.deliveredFile) ? { deliveredFile: value.deliveredFile as string } : {}),
    ...(readStrings(value.usedGrants).length > 0
      ? { usedGrants: readStrings(value.usedGrants) }
      : {}),
    ...(value.dryRun === true ? { dryRun: true } : {}),
    ...(readWouldDo(value.wouldDo).length > 0 ? { wouldDo: readWouldDo(value.wouldDo) } : {}),
    ...(readStrings(value.neededGrants).length > 0
      ? { neededGrants: readStrings(value.neededGrants) }
      : {}),
    ...(text(value.title) ? { title: value.title as string } : {}),
    ...(typeof value.projectId === "string" ? { projectId: value.projectId } : {}),
    ...(typeof value.unread === "boolean" ? { unread: value.unread } : {}),
    ...(typeof value.problem === "boolean" ? { problem: value.problem } : {})
  };
}

/** The runs of a `listAgentRuns` / `listAgentInbox` result; null for a failure. */
export function readAgentRuns(result: unknown): AgentRunView[] | null {
  if (!isRecord(result) || result.success !== true || !Array.isArray(result.runs)) return null;
  return result.runs.map(readAgentRun).filter((run): run is AgentRunView => run !== null);
}

function readGrantUse(value: unknown): Record<string, number> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, number] => typeof entry[1] === "number" && entry[1] > 0
    )
  );
}

import type { AgentRunStartKind, AgentRunStatus } from "./run-policy.js";
import type { AgentTrustState } from "./agent-trust.js";
import type { NotifyMode } from "../sub-agent/quiet-run.js";
import type { AgentDiagnosticWire, AgentDidNotRunWire } from "./agents-wire.js";

export interface AgentRunWire {
  sessionId: string;
  /**
   * A chat exists for this record. False for `skipped` and `blocked` records,
   * whose `sessionId` is synthetic: never open it.
   */
  hasChat: boolean;
  agent: string;
  trigger: AgentRunStartKind;
  startedAt: number;
  status: AgentRunStatus;
  /** Whether the end of this run is news (`runNotifies`): post a notification only when true. */
  notifies: boolean;
  /**
   * Why the run did not go well, worded in the caller's language: the problems,
   * the delivery failure or the reason. Absent when there is nothing to say.
   */
  reasonText?: string;
  /** `reasonText` without paths and commands; absent for free text (a tool's own error). */
  reasonTextShort?: string;
  /** The path-free codes behind `reasonText`; the sentence is rebuilt from it. Not for display. */
  reasonKey?: string;
  endedAt?: number;
  openedAt?: number;
  archived?: boolean;
  scheduledFor?: string;
  error?: string;
  /** The run ended on "nothing new": no notification, not unread. */
  quiet?: boolean;
  /**
   * A `skipped` record stands for this many consecutive identical skips (absent = 1):
   * `startedAt` is the first, `endedAt` the latest.
   */
  skipCount?: number;
  /** The agent's notification mode when the run started. */
  notifyMode?: NotifyMode;
  /** A `blocked` run: the facts that stopped it. */
  problems?: AgentDiagnosticWire[];
  /** Library ref of the Markdown file the answer was delivered to (`deliver: [file]`). */
  deliveredFile?: string;
  /** The answer could not be written to the library; the run still counts as a problem. */
  deliveryError?: string;
  /** Grant rules that allowed a call of this run. */
  usedGrants?: string[];
  /** A dry run: write- and delete-class tools were not run. */
  dryRun?: boolean;
  /** Dry run: what the agent would have done (simulated or skipped calls, in order). */
  wouldDo?: AgentWouldDoWire[];
  /**
   * Dry run: rules that cover everything the run used and the current grants do not: builtin
   * calls it simulated or read, and MCP tools the person ran for real (named tool rules).
   */
  neededGrants?: string[];
}

/** One call a dry run did not run: a simulated builtin write or an MCP call the person skipped. */
export interface AgentWouldDoWire {
  tool: string;
  /** The call as a person reads it. */
  label: string;
  /** The builtin effect class; absent for an MCP tool (nothing Mokun trusts classes it). */
  access?: "write" | "delete";
  /** The grant rule that would cover it. */
  rule: string;
  argsSummary: string;
}

/** A broader read rule offered after repeated one-off allowed reads. */
export interface AgentGrantSuggestionWire {
  rule: string;
  /** `domains`: allowed pages of different sites; `folder`: allowed files of one folder. */
  basis: "domains" | "folder";
  count: number;
  /** A few of the allowed reads it would cover. */
  examples: string[];
}

export type AgentInboxFilter = "all" | "unread" | "problems";

/** One run in the cross-agent inbox. */
export interface AgentInboxRunWire extends Omit<AgentRunWire, "error"> {
  title: string;
  projectId: string;
  /** Finished, unattended, never opened and not quiet. */
  unread: boolean;
  /** Failed, or an occurrence that did not run for a reason the user did not choose. */
  problem: boolean;
  /** Why it failed or was skipped. A companion client gets `reasonCodes` instead. */
  reason?: string;
  /** Companion only: the codes of the problems that stopped the run (no free text). */
  reasonCodes?: string[];
}

/** A run that waits for an answer (pushed as `agentsStatus.waiting`). */
export interface AgentWaitingWire {
  sessionId: string;
  agent: string;
  title: string;
  projectId: string;
  toolName?: string;
  /** `toolName` as a person reads it. */
  toolLabel?: string;
  reason?: string;
  /** The rule "Immer erlauben" would add to the agent's grants. */
  rememberRule?: string;
  /** `toolCallId` of the pending ask; `resolvePermission` for an agent run must echo it. */
  askId?: string;
  /**
   * Present on a dry run's question about one MCP tool: `resolvePermission` with
   * `allowed: true` runs the call for real, `allowed: false` skips it. Such an ask offers
   * no `rememberRule`; the answer holds for the tool until the dry run ends. A companion
   * client gets no `argsSummary`.
   */
  dryRun?: {
    /** What the server says about the tool, when it said anything; a claim, not a class. */
    hint?: "reads" | "destructive";
    /** The first call's arguments, short. */
    argsSummary?: string;
  };
}

/** A trigger that cannot work right now (folder missing, watcher stopped). */
export interface AgentTriggerDiagnosticWire {
  agent: string;
  title: string;
  projectId: string;
  /** In the request's UI language; "" for a companion, which reads no path. */
  message: string;
  /** What the sentence says, for a client that acts on it. */
  code?: string;
  /** The folder. */
  subject?: string;
  /** What the operating system said when the folder could not be watched. */
  detail?: string;
}

export interface AgentNextRunWire {
  agent: string;
  title: string;
  projectId: string;
  nextRunAt: string;
}

/**
 * A trigger that fired and has not started yet ("due since 08:00, waiting for
 * the model, next attempt 08:07"). One entry per due schedule slot; the files of
 * a folder trigger that wait together are one entry, and so is each pull request.
 */
export interface AgentPendingWire {
  kind: "schedule" | "folder" | "pull_request";
  /** ISO time the occurrence became due (a folder entry: its oldest file). */
  dueSince: string;
  /** ISO time of the schedule slot it is for. */
  scheduledFor?: string;
  /** Files waiting (folder entries). */
  fileCount?: number;
  /** The pull request (`pull_request` entries). */
  pullRequest?: number;
  /** Failed attempts so far. */
  attempts: number;
  /** ISO time of the next automatic attempt. */
  nextAttemptAt: string;
  /** Why the last attempt did not start: a ledger `code:subject` list or `agent_busy`; absent before the first. */
  reason?: string;
  /** `reason` in words, in the caller's language. */
  reasonText?: string;
  reasonTextShort?: string;
}

/** One agent of the visible scopes, for menus that offer Run now. */
export interface AgentStatusEntryWire {
  name: string;
  title: string;
  projectId: string;
  /** ISO time of the next scheduled run; absent when paused or without a schedule. */
  nextRunAt?: string;
  /** The agent's own pause; the global one is `AgentsStatusWire.paused`. */
  paused: boolean;
  /** Preflight problems of the current definition; a client notifies when this appears or changes. */
  diagnostics?: AgentDiagnosticWire[];
  /** Consent state (see `AgentSummaryWire.trust`); absent when no consent is needed. */
  trust?: AgentTrustState;
  /** Triggers that fired and wait to start; absent when nothing waits. */
  pending?: AgentPendingWire[];
  /** Effective notification mode (the written one, else the default for its triggers). */
  notifyMode?: NotifyMode;
  /** The latest occurrence that did not run, while no later run happened. */
  didNotRun?: AgentDidNotRunWire;
}

/** A settled or blocked unattended run, for the notification a client posts. */
export interface AgentRunEndWire {
  sessionId: string;
  agent: string;
  title: string;
  projectId: string;
  /** `blocked` never started and has no chat: its `sessionId` is synthetic. */
  status: "completed" | "failed" | "blocked";
  /** Epoch ms the run settled. */
  endedAt: number;
  /** The runtime's verdict: not quiet, not muted by the agent's notify mode. Post a notification when true. */
  notifies: boolean;
}

/** What a tray / menu bar lists, in the caller's language (`X-Mokun-Ui-Locale`). */
export interface AgentsTrayWire {
  waiting: Array<{ sessionId: string; projectId: string; title: string; label: string }>;
  agents: Array<{
    name: string;
    title: string;
    projectId: string;
    paused: boolean;
    /** The next scheduled run as the locale writes it ("08:00", "Mon 08:00"); absent without one. */
    nextRunText?: string;
    /** The definition has powers nobody consented to yet: its triggers do not fire until `trustAgentDefinition`. */
    needsTrust: boolean;
  }>;
  pausedAll: boolean;
}

/** The `agentsStatus` state field and the `getAgentsStatus` result. */
export interface AgentsStatusWire {
  waiting: AgentWaitingWire[];
  /**
   * Finished unattended runs the user has not opened (quiet ones excluded), and
   * blocked ones whose agent has not run since.
   */
  unreadCount: number;
  /** Global pause: no schedule or folder start anywhere. */
  paused: boolean;
  nextRuns: AgentNextRunWire[];
  /** Every agent of the chat projects and the app-wide ones: soonest next run first, then by title. */
  agents: AgentStatusEntryWire[];
  /** Any agent (chat project or app-wide) has a schedule or folder trigger: keep the runtime alive. */
  keepAlive: boolean;
  /** The tray / menu bar summary, localized per connection. */
  tray: AgentsTrayWire;
  /**
   * Agents (all scopes) that need consent before they run unattended again;
   * the "N agents need your trust" notice. Absent at zero, so it clears itself
   * as the user trusts them.
   */
  needsTrustCount?: number;
  /**
   * Set by a code runtime: the workspace whose agents it serves. A client that
   * wants those triggers to fire keeps this runtime alive while `keepAlive`.
   */
  workspace?: string;
  /** Absent when every trigger works. */
  triggerDiagnostics?: AgentTriggerDiagnosticWire[];
  /**
   * The latest settled unattended runs of this runtime, newest first and
   * bounded. A client posts a notification for each it has not seen (by
   * `sessionId` + `endedAt`) with `notifies` true, whichever runtime is in front.
   */
  recentEnds?: AgentRunEndWire[];
}

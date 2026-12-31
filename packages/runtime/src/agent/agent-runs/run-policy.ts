/** Pure run-list decisions for agent runs; adapters map their records onto these shapes. */

import type { SubmitUntrustedInput } from "../provenance/untrusted-content-ledger.js";
import type { NotifyMode } from "../sub-agent/quiet-run.js";

export type AgentRunStartKind =
  | "mention"
  | "schedule"
  | "folder"
  | "pull_request"
  | "manual"
  | "test"
  /** Started from outside the app (`mokun agent run`, a deep link). */
  | "external";
/**
 * Whether a start kind's typed text comes from outside the app. Every kind
 * must say so: a new kind that carries outside text has to reach the ledger.
 */
export const START_KIND_TEXT_IS_OUTSIDE: Record<AgentRunStartKind, boolean> = {
  mention: false,
  schedule: false,
  folder: false,
  pull_request: false,
  manual: false,
  test: false,
  external: true
};

/**
 * The outside content a start hands its first message — external text, what
 * others wrote on a pull request, the files of a folder trigger and the
 * folders that run may read — as the ledger
 * input of that submit. Undefined when the start carries none.
 */
export function agentRunUntrustedInput(
  kind: AgentRunStartKind,
  request: {
    extraText?: string;
    pullRequest?: { outside: string };
    files?: readonly string[];
    readFolders?: readonly string[];
  }
): SubmitUntrustedInput | undefined {
  const text = START_KIND_TEXT_IS_OUTSIDE[kind]
    ? request.extraText?.trim()
    : request.pullRequest?.outside;
  const sourcePaths = request.files ?? [];
  const foreignRoots = request.readFolders ?? [];
  if (!text && sourcePaths.length === 0 && foreignRoots.length === 0) return undefined;
  return {
    ...(text ? { text } : {}),
    ...(sourcePaths.length > 0 ? { sourcePaths } : {}),
    ...(foreignRoots.length > 0 ? { foreignRoots } : {})
  };
}

export type AgentRunStatus =
  | "running"
  | "waiting"
  | "completed"
  | "failed"
  | "cancelled"
  | "skipped"
  /** Preflight failed: the run never started and has no chat. */
  | "blocked";

export interface AgentRunRecord {
  sessionId: string;
  agent: string;
  trigger: AgentRunStartKind;
  /** Epoch ms. */
  startedAt: number;
  status: AgentRunStatus;
  /** Epoch ms of the first time the user opened or continued the run chat. */
  openedAt?: number;
  archived?: boolean;
  /** Epoch ms the run settled. */
  endedAt?: number;
  /** The run ended on "nothing new": never unread, never notifies. */
  quiet?: boolean;
  /** Why a run failed or an occurrence was skipped. */
  error?: string;
  /** The answer could not be delivered (`deliver: [file]`); the run itself finished. */
  deliveryError?: string;
  /** The agent's notification mode when the run started; `never` leaves nothing unread. */
  notifyMode?: NotifyMode;
}

/** The run has settled: nothing moves its status any more. The one reading of "terminal". */
export function isTerminalStatus(status: AgentRunStatus): boolean {
  return status !== "running" && status !== "waiting";
}

/** `error` of a schedule slot that fell into a pause: intended, so not a problem. */
export const SKIP_REASON_PAUSED = "paused";

/** Why an unattended start waits: its due occurrence stays and is tried again. */
export type StartWaitReason = "agent_busy" | "lane_busy";

export type RunStartDecision =
  { action: "start" } | { action: "wait"; reason: StartWaitReason; blockedBy: string };

/**
 * Last runs kept per agent before never-opened ones are archived.
 * @provenance design A browsable history window; archiving hides, never deletes.
 */
export const AGENT_RUN_RETENTION = 50;

const UNATTENDED: ReadonlySet<AgentRunStartKind> = new Set(["schedule", "folder", "pull_request"]);

/** Whether nobody watches this start: a due occurrence serves it, and keeps it while it waits. */
export function isUnattendedStart(kind: AgentRunStartKind): boolean {
  return UNATTENDED.has(kind);
}

/**
 * Who holds the model endpoint an unattended start would use. `gated` is the
 * endpoint's verdict (`servingLane`); the holders are session ids of an agent
 * run or a generating chat on that same endpoint.
 */
export interface RunLaneFacts {
  gated: boolean;
  runOnLane?: string;
  chatOnLane?: string;
}

/**
 * A running or waiting run of the same agent, or a holder of its single-slot
 * model endpoint, makes an unattended start wait: runs never stack and two
 * interleaved chats never evict each other's prompt cache. The due occurrence
 * is the record while it waits. User-started runs always start.
 */
export function decideRunStart(
  kind: AgentRunStartKind,
  agent: string,
  runs: readonly AgentRunRecord[],
  lane?: RunLaneFacts
): RunStartDecision {
  if (!UNATTENDED.has(kind)) return { action: "start" };
  const busy = runs.find(
    (r) => r.agent === agent && (r.status === "waiting" || r.status === "running")
  );
  if (busy) return { action: "wait", reason: "agent_busy", blockedBy: busy.sessionId };
  const holder = lane?.gated ? (lane.runOnLane ?? lane.chatOnLane) : undefined;
  return holder ? { action: "wait", reason: "lane_busy", blockedBy: holder } : { action: "start" };
}

/** Whether a run chat shows in the normal chat list. */
export function isListedInChatList(run: AgentRunRecord): boolean {
  return (
    run.status === "waiting" ||
    run.status === "failed" ||
    run.trigger === "mention" ||
    run.openedAt !== undefined
  );
}

/** Session ids of runs to archive: beyond the newest `keep` per agent, finished and never opened. */
export function pickRunsToArchive(
  runs: readonly AgentRunRecord[],
  keep: number = AGENT_RUN_RETENTION
): string[] {
  const byAgent = new Map<string, AgentRunRecord[]>();
  for (const run of runs) {
    const list = byAgent.get(run.agent) ?? [];
    list.push(run);
    byAgent.set(run.agent, list);
  }
  const picked: string[] = [];
  for (const list of byAgent.values()) {
    list.sort((a, b) => b.startedAt - a.startedAt);
    for (const run of list.slice(keep)) {
      const finished = isTerminalStatus(run.status);
      if (finished && run.openedAt === undefined && !run.archived) picked.push(run.sessionId);
    }
  }
  return picked;
}

/** Whether nobody in the app started this run, so its end has to be told. */
export function isNewsTrigger(kind: AgentRunStartKind): boolean {
  return UNATTENDED.has(kind) || kind === "external";
}

/**
 * Whether the end of a run is news: it finished (done or failed) or could not
 * start (blocked), nobody started it by hand, it did not end on "nothing new"
 * and its agent does not mute it. The one reading behind a notification and the
 * unread mark.
 */
export function runNotifies(run: AgentRunRecord): boolean {
  if (!isNewsTrigger(run.trigger)) return false;
  if (run.quiet || run.notifyMode === "never") return false;
  return run.status === "completed" || run.status === "failed" || run.status === "blocked";
}

/** Finished and never opened, nothing to read if quiet. */
export function isUnreadRun(run: AgentRunRecord): boolean {
  return runNotifies(run) && !run.archived && run.openedAt === undefined;
}

/** Failed or blocked runs and occurrences that did not run for a reason the user did not choose. */
export function isProblemRun(run: AgentRunRecord): boolean {
  if (run.status === "failed" || run.status === "blocked" || run.deliveryError) return true;
  return run.status === "skipped" && run.error !== SKIP_REASON_PAUSED;
}

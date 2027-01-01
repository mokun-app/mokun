/**
 * `sessionActivity` — the runtime's status row for every live chat of this
 * runtime, the focused one included (runtime `ipc/session-activity.ts`, a
 * patchable snapshot scalar). A chat absent from the map is idle and not
 * loaded. The runtime owns the data; this module only validates it and picks
 * the one badge a sidebar row shows.
 */
import {
  readPullRequestWaits,
  type PullRequestWaits,
  type RunOutcome
} from "../domain/attention-notifications.js";
import { isRecord } from "../domain/is-record.js";

/** The runtime's one status word per chat (runtime `ActivityStatus`). */
export type ActivityStatus = "waiting_permission" | "waiting_input" | "running" | "failed" | "idle";

export interface SessionActivityView {
  status: ActivityStatus;
  generating: boolean;
  phase: string;
  pendingPermission: boolean;
  pendingUserInput: boolean;
  /** The failure notice when the chat's last run failed. */
  error: string | null;
  /** How the last run ended, once settled (notification routing). */
  outcome?: RunOutcome;
  /** Its pull request waits for the user. */
  pullRequest?: PullRequestWaits;
  /** Its run completed in the background and the chat was not opened since (runtime `unseenCompletions`). */
  done?: boolean;
}

export type SessionActivityMap = Readonly<Record<string, SessionActivityView>>;

/** Some chat is mid-run, or its run waits for the user: stopping the runtime now loses it. */
export function anyChatWorking(activity: SessionActivityMap): boolean {
  return Object.values(activity).some(
    (row) => row.generating || row.pendingPermission || row.pendingUserInput
  );
}

export const EMPTY_SESSION_ACTIVITY: SessionActivityMap = Object.freeze({});

/** The badge a session row renders: the presentation of the runtime's `status` word. */
export type SessionRowStatus = "needsApproval" | "needsInput" | "error" | "running";

const ACTIVITY_STATUSES: ReadonlySet<unknown> = new Set([
  "waiting_permission",
  "waiting_input",
  "running",
  "failed",
  "idle"
]);

const RUN_OUTCOMES: ReadonlySet<unknown> = new Set(["completed", "blocked", "failed", "cancelled"]);

function readEntry(value: unknown): SessionActivityView | null {
  if (!isRecord(value)) return null;
  const pullRequest = readPullRequestWaits(value.pullRequest);
  return {
    status: ACTIVITY_STATUSES.has(value.status) ? (value.status as ActivityStatus) : "idle",
    generating: value.generating === true,
    phase: typeof value.phase === "string" ? value.phase : "idle",
    pendingPermission: value.pendingPermission === true,
    pendingUserInput: value.pendingUserInput === true,
    error: typeof value.error === "string" && value.error.trim() ? value.error : null,
    ...(RUN_OUTCOMES.has(value.outcome) ? { outcome: value.outcome as RunOutcome } : {}),
    ...(pullRequest ? { pullRequest } : {})
  };
}

function sameEntry(a: SessionActivityView, b: SessionActivityView): boolean {
  return (
    a.status === b.status &&
    a.generating === b.generating &&
    a.phase === b.phase &&
    a.pendingPermission === b.pendingPermission &&
    a.pendingUserInput === b.pendingUserInput &&
    a.error === b.error &&
    a.outcome === b.outcome &&
    a.pullRequest?.id === b.pullRequest?.id
  );
}

/**
 * Validate the wire map. Malformed rows are dropped; an absent or malformed
 * map is empty (no live chat reported). Returns `current` when nothing
 * changed so subscribers keep a stable reference.
 */
export function readSessionActivity(
  value: unknown,
  current: SessionActivityMap
): SessionActivityMap {
  const next: Record<string, SessionActivityView> = {};
  if (isRecord(value)) {
    for (const [sessionId, raw] of Object.entries(value)) {
      if (sessionId.length === 0) continue;
      const entry = readEntry(raw);
      if (entry) next[sessionId] = entry;
    }
  }
  const ids = Object.keys(next);
  if (ids.length === 0) return Object.keys(current).length === 0 ? current : EMPTY_SESSION_ACTIVITY;
  if (ids.length === Object.keys(current).length) {
    const unchanged = ids.every((id) => {
      const before = current[id];
      return before !== undefined && sameEntry(before, next[id] as SessionActivityView);
    });
    if (unchanged) return current;
  }
  return next;
}

const IDLE_ROW: SessionActivityView = {
  status: "idle",
  generating: false,
  phase: "idle",
  pendingPermission: false,
  pendingUserInput: false,
  error: null
};

/**
 * Fold the runtime's `unseenCompletions` (chat ids) into the rows as `done`. A
 * released chat has no live row, so it gets an idle one carrying only the flag.
 */
export function withUnseenCompletions(
  activity: SessionActivityMap,
  unseen: unknown
): SessionActivityMap {
  if (!Array.isArray(unseen) || unseen.length === 0) return activity;
  const next: Record<string, SessionActivityView> = { ...activity };
  for (const id of unseen) {
    if (typeof id !== "string" || id.length === 0) continue;
    next[id] = { ...(activity[id] ?? IDLE_ROW), done: true };
  }
  return next;
}

const ROW_STATUS: Readonly<Record<ActivityStatus, SessionRowStatus | null>> = {
  waiting_permission: "needsApproval",
  waiting_input: "needsInput",
  failed: "error",
  running: "running",
  idle: null
};

export function sessionRowStatus(
  activity: SessionActivityView | undefined
): SessionRowStatus | null {
  return activity ? ROW_STATUS[activity.status] : null;
}

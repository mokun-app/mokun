/**
 * `sessionActivity` — every live conversation's status for the clients'
 * sidebars (running, waiting on a permission or a question, failed). The
 * runtime owns the projection; clients only render it. Patchable: a chat
 * starting or stopping in the background must not re-ship the transcript.
 */
import type { AgentStore } from "../store/agent-store.js";
import type { AgentState, PullRequestWaits, RunOutcome } from "../../contracts/agent-state.js";

/**
 * The one status word of a chat, ranked: an open ask outranks the spinner (the
 * run waits on the user), the spinner outranks a past failure (a resubmitted
 * chat is running before its phase is rewritten).
 */
export type ActivityStatus = "waiting_permission" | "waiting_input" | "running" | "failed" | "idle";

export interface SessionActivity {
  /** What every sidebar badge renders; clients never re-derive it from the flags below. */
  status: ActivityStatus;
  generating: boolean;
  phase: string;
  pendingPermission: boolean;
  pendingUserInput: boolean;
  /** The failure notice when the last run failed. */
  error?: string;
  /**
   * How the last run ended, once it settled (absent while running). Lands in
   * the same update that turns `generating` off, so a client reading the
   * generating → idle edge reads the outcome with it.
   */
  outcome?: RunOutcome;
  /** Its pull request is ready to merge, or a check needs the user (`agent/pull-request-care`). */
  pullRequest?: PullRequestWaits;
}

export function activityStatusOf(flags: {
  generating: boolean;
  phase: string;
  pendingPermission: boolean;
  pendingUserInput: boolean;
}): ActivityStatus {
  if (flags.pendingPermission) return "waiting_permission";
  if (flags.pendingUserInput) return "waiting_input";
  if (flags.generating) return "running";
  return flags.phase === "failed" ? "failed" : "idle";
}

export function sessionActivityOf(state: AgentState): SessionActivity {
  const flags = {
    generating: state.generating || state.isLoading,
    phase: state.generationPhase,
    pendingPermission: Boolean(state.pendingPermission),
    pendingUserInput: Boolean(state.pendingUserInput)
  };
  return {
    status: activityStatusOf(flags),
    ...flags,
    ...(state.generationPhase === "failed" && state.generationNotice
      ? { error: state.generationNotice }
      : {}),
    ...(state.lastRunOutcome && !state.generating && !state.isLoading
      ? { outcome: state.lastRunOutcome }
      : {}),
    ...(state.pullRequestWaits ? { pullRequest: state.pullRequestWaits } : {})
  };
}

/** Stable text of one activity — hosts notify only when it changes. */
export function sessionActivityKey(state: AgentState): string {
  return JSON.stringify(sessionActivityOf(state));
}

export function projectSessionActivity(
  stores: readonly AgentStore[]
): Record<string, SessionActivity> {
  const out: Record<string, SessionActivity> = {};
  for (const store of stores) {
    const state = store.getState();
    out[state.sessionId] = sessionActivityOf(state);
  }
  return out;
}

/** Whether any chat is mid-run or parked on the user: the Mac's keep-awake and pool-eviction question. */
export function anySessionBusy(activity: Readonly<Record<string, SessionActivity>>): boolean {
  return Object.values(activity).some(
    (row) => row.generating || row.pendingPermission || row.pendingUserInput
  );
}

/** One word per conversation for listings (`mokun mcp`, `list_sessions`). */
export type ChatStatus = "running" | "waiting_for_user" | "failed" | "idle";

export function chatStatus(activity: SessionActivity | undefined): ChatStatus {
  switch (activity?.status) {
    case "waiting_permission":
    case "waiting_input":
      return "waiting_for_user";
    case "running":
    case "failed":
      return activity.status;
    default:
      return "idle";
  }
}

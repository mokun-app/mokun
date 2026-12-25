// ── Run settle policy ───────────────────────────────────────────────────────
// When a run record that claims to be live is settled, and how: from its
// chat's activity, because its process is gone, or because its queued turn
// never came. Pure decisions over a record and the facts around it; the ledger
// applies the patch.
import { isTerminalStatus, type AgentRunStatus } from "./run-policy.js";
import type { SessionActivity } from "../session/session-activity.js";

import type { LedgerRun } from "./agent-run-ledger-doc.js";

/**
 * Start times of one process read two ways (the run record, `ps`) differ by this much at most.
 * @provenance external `ps` reports start times at one-second resolution.
 */
export const PID_START_TOLERANCE_MS = 5000;

/** What decides whether a run that claims to be running still is. */
export interface OrphanProbe {
  isAlive(pid: number): boolean;
  /** Start time (epoch ms) of a live process; undefined when it cannot be told. */
  startedAtOf?(pid: number): number | undefined;
  /** The run chat is live in this process or saved on disk. */
  chatExists(sessionId: string): boolean;
  /** This process; only its own runs are judged by their chat. */
  ownPid?: number;
  /**
   * Epoch ms of the machine's boot. Where a process' start time cannot be read
   * (`startedAtOf` unknown), a run that began before it cannot be alive: its
   * pid is another process' now.
   */
  bootedAt?: number;
}

/**
 * The status a run chat's activity implies. Only the live signals move a run:
 * an ask (waiting), generating (running) and the settled outcome; a blocked
 * run needs the user like a failed one. Terminal statuses stay.
 */
export function statusFromActivity(
  current: AgentRunStatus,
  activity: SessionActivity | undefined
): AgentRunStatus {
  if (!activity || isTerminalStatus(current)) return current;
  if (activity.pendingPermission || activity.pendingUserInput) return "waiting";
  if (activity.generating) return "running";
  switch (activity.outcome) {
    case "completed":
      return "completed";
    case "failed":
    case "blocked":
      return "failed";
    case "cancelled":
      return "cancelled";
    default:
      return current;
  }
}

/** A run whose process died, whose pid was reused, or whose chat was deleted; undefined while it can still be alive. */
export function orphanPatch(
  run: LedgerRun,
  probe: OrphanProbe,
  now: number
): Partial<LedgerRun> | undefined {
  const interrupted = { status: "failed" as const, endedAt: now, error: "interrupted" };
  if (run.pid === undefined || !probe.isAlive(run.pid)) return interrupted;
  const actual = probe.startedAtOf?.(run.pid);
  if (
    actual === undefined &&
    probe.bootedAt !== undefined &&
    run.startedAt < probe.bootedAt - PID_START_TOLERANCE_MS
  ) {
    return interrupted;
  }
  if (
    run.pidStartedAt !== undefined &&
    actual !== undefined &&
    Math.abs(actual - run.pidStartedAt) > PID_START_TOLERANCE_MS
  ) {
    return interrupted;
  }
  if (run.pid === probe.ownPid && !probe.chatExists(run.sessionId)) {
    return { status: "cancelled", endedAt: now, error: "chat_deleted", archived: true };
  }
  return undefined;
}

/** Where a run's item is in its chat's composer queue (`AgentController.composerItemPhase`). */
export interface QueuedFacts {
  phase: "queued" | "running" | "gone";
}

/**
 * A queued run is not moved by the turn in front of it. It is decided by its
 * own item id: still queued is waiting, taken out and sent is its own running
 * turn (the activity then belongs to it), and out of the queue without a turn
 * is removed. Never from elapsed time or message counts.
 */
export function queuedRunVerdict(facts: QueuedFacts): "waiting" | "running" | "removed" {
  if (facts.phase === "queued") return "waiting";
  return facts.phase === "running" ? "running" : "removed";
}

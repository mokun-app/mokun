// ── Due schedule slots ──────────────────────────────────────────────────────
// A slot that fired is claimed in the ledger together with its due record; this
// serves those records: start, retry with a growing gap, or let one expire once
// it is nearer to the next regular run than to its own time. The scheduler owns
// when this runs (its tick and its signals); the ledger owns what is due.
import { blockedUntilExpiry, dueStep, expiredSlotReason, retryDelayMs } from "./due-policy.js";
import { agentConfigKey } from "./preflight.js";
import { entryNotifyMode } from "./agent-trigger-state.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { scheduleTriggerKey, slotIsFresh, type ScheduleTrigger } from "../sub-agent/schedule.js";
import { SKIP_REASON_PAUSED } from "./run-policy.js";

import type { AgentRunRequest, AgentRunStart } from "./agent-run-start.js";
import type { AgentRunLedger } from "./agent-run-ledger.js";
import type { DueOccurrence } from "./agent-run-ledger-due.js";
import type { ScheduledAgent } from "./agent-scheduler.js";

export type DueLedger = Pick<
  AgentRunLedger,
  | "batch"
  | "claimSchedule"
  | "claimSlot"
  | "dueOccurrences"
  | "failedDue"
  | "recordBlocked"
  | "recordSkipped"
  | "settleDue"
>;

export interface ScheduleDueDeps {
  agents(): ScheduledAgent[];
  home(agent: ScheduledAgent): { root: string };
  /** Project roots whose slots this runtime serves; the ledger also holds other runtimes' due slots, which are not ours to judge. */
  servedRoots(): readonly string[];
  ledger: DueLedger;
  paused(agent: ScheduledAgent): boolean;
  startRun(request: AgentRunRequest): Promise<AgentRunStart>;
}

/** What the scheduler lends the due logic: the zone now, and whether this process still holds the lease. */
export interface DueContext {
  timeZone(): string | undefined;
  /** False once stopped or when the lease went to another runtime; checked before every claim and start. */
  holdsLease(): boolean;
}

function skip(
  deps: ScheduleDueDeps,
  agent: ScheduledAgent,
  at: string,
  reason: string,
  now: number
) {
  deps.ledger.recordSkipped({
    projectRoot: deps.home(agent).root,
    agent: agent.entry.name,
    trigger: "schedule",
    scheduledFor: at,
    reason,
    now
  });
}

/**
 * Claims one slot for this runtime. A fresh slot becomes due in the same
 * transaction that moves the cursor; older ones and a stale latest one are
 * recorded as missed, all in that one write. A paused agent's slot is dropped
 * (resuming never replays it). False when the lease is gone or another runtime
 * claimed the slot first.
 */
export function claimScheduleSlot(
  deps: ScheduleDueDeps,
  context: DueContext,
  claim: {
    agent: ScheduledAgent;
    trigger: ScheduleTrigger;
    occurrence: Date;
    older: readonly Date[];
    fresh: boolean;
    now: Date;
  }
): boolean {
  if (!context.holdsLease()) return false;
  const { agent, trigger, occurrence, now } = claim;
  const { ledger } = deps;
  const projectRoot = deps.home(agent).root;
  const iso = occurrence.toISOString();
  const triggerKey = scheduleTriggerKey(trigger);
  const paused = deps.paused(agent);
  let claimed = false;
  ledger.batch(() => {
    claimed = ledger.claimSlot({
      projectRoot,
      agent: agent.entry.name,
      triggerKey,
      iso,
      now: now.getTime(),
      due: claim.fresh && !paused
    });
    if (!claimed) return;
    if (paused) return skip(deps, agent, iso, SKIP_REASON_PAUSED, now.getTime());
    for (const passed of claim.older)
      skip(deps, agent, passed.toISOString(), "missed", now.getTime());
    if (!claim.fresh) skip(deps, agent, iso, "missed", now.getTime());
  });
  return claimed;
}

function triggerOf(
  deps: ScheduleDueDeps,
  row: DueOccurrence
): { agent: ScheduledAgent; trigger: ScheduleTrigger } | undefined {
  for (const agent of deps.agents()) {
    if (deps.home(agent).root !== row.projectRoot || agent.entry.name !== row.agent) continue;
    for (const trigger of agent.entry.triggers ?? []) {
      if (trigger.kind === "schedule" && scheduleTriggerKey(trigger) === row.triggerKey) {
        return { agent, trigger };
      }
    }
  }
  return undefined;
}

async function attempt(
  deps: ScheduleDueDeps,
  found: { agent: ScheduledAgent; trigger: ScheduleTrigger },
  row: DueOccurrence
): Promise<void> {
  const { agent, trigger } = found;
  const { ledger } = deps;
  let answer: AgentRunStart;
  try {
    answer = await deps.startRun({
      entry: agent.entry,
      project: agent.project,
      kind: "schedule",
      scheduledFor: row.target
    });
  } catch (error) {
    noteSuppressedError("agent-schedule-due.start", error, "best-effort");
    ledger.batch(() => {
      ledger.settleDue([row]);
      skip(deps, agent, row.target, "start_failed", Date.now());
    });
    return;
  }
  const step = dueStep(answer, trigger.every !== "once");
  if (step.action === "retry") {
    const now = Date.now();
    ledger.failedDue([row], {
      nextAttemptAt: now + retryDelayMs(row.attempts + 1),
      reason: step.reason
    });
  } else {
    ledger.settleDue([row]);
  }
}

/**
 * A slot that ran out of time. One whose start stayed blocked is a blocked run, news once per
 * unchanged reason; every other one, and each repeat, is counted as missed.
 */
function expireSlot(
  deps: ScheduleDueDeps,
  agent: ScheduledAgent,
  row: DueOccurrence,
  now: number
): void {
  deps.ledger.settleDue([row]);
  const problems = blockedUntilExpiry(row, now);
  const told =
    problems.length > 0 &&
    deps.ledger.recordBlocked({
      projectRoot: deps.home(agent).root,
      agent: agent.entry.name,
      trigger: "schedule",
      problems,
      reason: row.lastReason!,
      blockedKey: agentConfigKey(agent.entry),
      notifyMode: entryNotifyMode(agent.entry),
      scheduledFor: row.target,
      now
    });
  if (!told) skip(deps, agent, row.target, expiredSlotReason(row.lastReason), now);
}

/**
 * One pass over the due slots. `force` tries every one now (a signal that may
 * have fixed the cause arrived); otherwise only those whose wait ran out.
 * Expiry is judged on every pass. True when something was started, retried or expired.
 */
export async function serveScheduleDue(
  deps: ScheduleDueDeps,
  context: DueContext,
  options: { force: boolean }
): Promise<boolean> {
  let handled = false;
  const served = new Set(deps.servedRoots());
  for (const row of deps.ledger.dueOccurrences({ kind: "schedule" })) {
    if (!served.has(row.projectRoot)) continue;
    if (!context.holdsLease()) return handled;
    const found = triggerOf(deps, row);
    const now = Date.now();
    if (!found || deps.paused(found.agent)) {
      // The trigger is gone, or the agent paused since: dropped, never replayed.
      deps.ledger.batch(() => {
        deps.ledger.settleDue([row]);
        if (found) skip(deps, found.agent, row.target, SKIP_REASON_PAUSED, now);
      });
      handled = true;
    } else if (
      !slotIsFresh(found.trigger, new Date(row.target), new Date(now), context.timeZone())
    ) {
      deps.ledger.batch(() => expireSlot(deps, found.agent, row, now));
      handled = true;
    } else if (options.force || row.nextAttemptAt <= now) {
      await attempt(deps, found, row);
      handled = true;
    }
  }
  return handled;
}

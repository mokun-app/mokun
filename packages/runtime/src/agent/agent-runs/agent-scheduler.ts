// ── Agent scheduler ─────────────────────────────────────────────────────────
// One timer to the earliest next occurrence across every agent with a schedule
// trigger. Every wake-up — the timer, a start, a catalog change, a wall-clock
// jump, a time-zone change — runs the same reconcile: per trigger, the most
// recent slot since the last one handled is claimed (cursor and due record in
// one transaction) and older missed ones are recorded; then every due slot is
// served (`agent-schedule-due.ts`): started, retried while the cause may pass,
// or recorded as missed once a later regular slot is nearer.
import {
  missedOccurrence,
  nextOccurrence,
  scheduleTriggerKey,
  type ScheduleTrigger
} from "../sub-agent/schedule.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { validTimeZone } from "../sub-agent/schedule-clock.js";
import type { AgentCatalogEntry } from "../sub-agent/agent-definitions.js";

import type { AgentProject } from "./agent-catalog.js";
import {
  claimScheduleSlot,
  serveScheduleDue,
  type DueContext,
  type DueLedger,
  type ScheduleDueDeps
} from "./agent-schedule-due.js";
import type { AgentRunLedger } from "./agent-run-ledger.js";
import type { SchedulerLock } from "./agent-scheduler-lock.js";

export interface ScheduledAgent {
  project: AgentProject;
  entry: AgentCatalogEntry;
}

export interface SchedulerDeps extends Omit<ScheduleDueDeps, "ledger"> {
  /** Where an agent's runs (and so its ledger entries) live. */
  ledger: DueLedger & Pick<AgentRunLedger, "expediteDue" | "lastScheduledAt">;
  lock: SchedulerLock;
  /** The IANA zone schedules are written in; read on every use so a journey moves them. Absent: the process zone. */
  timeZone?(): string | undefined;
  /**
   * Epoch ms the agent's definition file last changed. A `once` trigger first
   * seen after its time runs only if the file was written before that time.
   */
  definitionModifiedAt?(agent: ScheduledAgent): number | undefined;
  /** After occurrences were handled: the status' next runs changed. */
  onHandled?(): void;
  /** Every coarse check, owner or not (retention, folder re-sync). */
  onTick?(owner: boolean): void;
}

/**
 * Longest delay `setTimeout` accepts; a longer one fires at once.
 * @provenance external Node.js timers use a signed 32-bit millisecond delay.
 */
export const MAX_TIMER_DELAY_MS = 2 ** 31 - 1;

/**
 * Period of the coarse check that notices a wall-clock jump and refreshes the
 * lock heartbeat. A sleeping Mac stops the timers' monotonic clock but not the
 * wall clock, so after wake the check sees far more wall time than it waited.
 * @provenance design Wake-up latency of a missed slot against idle wake-ups; one tick every 30 s costs nothing.
 */
export const CHECK_INTERVAL_MS = 30_000;

/**
 * Wall time beyond the interval that counts as a jump: one more interval, so
 * a stalled event loop (GC, load) does not read as a sleep. A false alarm is
 * harmless — the reconcile is idempotent.
 * @provenance design One check interval.
 */
export const JUMP_TOLERANCE_MS = CHECK_INTERVAL_MS;

/**
 * A silent owner is replaced after three missed heartbeats.
 * @provenance design Tolerates a slow tick without leaving the schedules unserved for long.
 */
export const LOCK_STALE_MS = 3 * CHECK_INTERVAL_MS;

export { scheduleTriggerKey };

function scheduleTriggers(entry: AgentCatalogEntry): ScheduleTrigger[] {
  return (entry.triggers ?? []).filter((t): t is ScheduleTrigger => t.kind === "schedule");
}

export class AgentScheduler {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private check: ReturnType<typeof setInterval> | null = null;
  private lastCheckAt = 0;
  private owner = false;
  private stopped = true;
  private chain: Promise<void> = Promise.resolve();
  private serveQueued = false;
  private readonly due: DueContext = {
    timeZone: () => this.zone(),
    holdsLease: () => this.holdsLease()
  };

  constructor(private readonly deps: SchedulerDeps) {}

  /** This process fires the schedules of the config dir. */
  get isOwner(): boolean {
    return this.owner;
  }

  start(): void {
    if (this.check) return;
    this.stopped = false;
    this.lastCheckAt = Date.now();
    this.check = setInterval(() => this.tick(), CHECK_INTERVAL_MS);
    this.check.unref?.();
    void this.refresh();
  }

  stop(): void {
    this.stopped = true;
    if (this.check) clearInterval(this.check);
    this.check = null;
    this.disarm();
    if (this.owner) this.deps.lock.release();
    this.owner = false;
  }

  /** Definitions or the time zone changed (or the process just started): catch up, serve what is due, arm the next slot. */
  refresh(): Promise<void> {
    if (this.stopped) return this.chain;
    this.chain = this.chain.then(() => this.reconcile()).catch((e) => this.retryLater(e));
    return this.chain;
  }

  /** A signal that plausibly fixes what held a start back (a run ended): every waiting slot tries now. */
  retryDue(): Promise<void> {
    if (this.stopped || !this.owner) return this.chain;
    this.deps.ledger.expediteDue(Date.now());
    return this.serve(true);
  }

  private zone(): string | undefined {
    return validTimeZone(this.deps.timeZone?.());
  }

  /** The lease is renewed; false once stopped or when another runtime holds it. */
  private holdsLease(): boolean {
    if (this.stopped) return false;
    this.owner = this.deps.lock.tryAcquire();
    return this.owner;
  }

  private serve(force: boolean): Promise<void> {
    if (this.serveQueued && !force) return this.chain;
    this.serveQueued = true;
    this.chain = this.chain
      .then(() => {
        this.serveQueued = false;
        return this.serveDue(force);
      })
      .catch((e) => this.retryLater(e));
    return this.chain;
  }

  private async serveDue(force: boolean): Promise<void> {
    if (this.stopped || !this.owner) return;
    const handled = await serveScheduleDue(this.deps, this.due, { force });
    if (handled) this.deps.onHandled?.();
  }

  private tick(): void {
    if (this.stopped) return;
    const now = Date.now();
    const elapsed = now - this.lastCheckAt;
    this.lastCheckAt = now;
    const wasOwner = this.owner;
    this.owner = this.deps.lock.tryAcquire();
    const jumped = elapsed < 0 || elapsed > CHECK_INTERVAL_MS + JUMP_TOLERANCE_MS;
    if (!this.owner) this.disarm();
    else if (!wasOwner || jumped) void this.refresh();
    else void this.serve(false);
    this.deps.onTick?.(this.owner);
  }

  /** A failed reconcile (unreadable catalog) must not leave the schedules unarmed. */
  private retryLater(error: unknown): void {
    noteSuppressedError("agent-scheduler.reconcile", error, "best-effort");
    this.disarm();
    if (this.stopped) return;
    this.timer = setTimeout(() => void this.refresh(), CHECK_INTERVAL_MS);
    this.timer.unref?.();
  }

  private disarm(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private async reconcile(): Promise<void> {
    this.disarm();
    if (this.stopped) return;
    this.owner = this.deps.lock.tryAcquire();
    if (!this.owner) return;
    const agents = this.deps.agents();
    let handled = false;
    for (const agent of agents) {
      for (const trigger of scheduleTriggers(agent.entry)) {
        if (this.stopped || !this.holdsLease()) return;
        handled = this.catchUp(agent, trigger, new Date()) || handled;
      }
    }
    if (handled) this.deps.onHandled?.();
    // A reconcile follows a signal (catalog, zone, wake, new owner): waiting slots try again now.
    this.deps.ledger.expediteDue(Date.now());
    await this.serveDue(true);
    if (!this.stopped && this.owner) this.arm(agents);
  }

  /** Claims the most recent due slot of one trigger; true when one was handled. */
  private catchUp(agent: ScheduledAgent, trigger: ScheduleTrigger, now: Date): boolean {
    const home = this.deps.home(agent);
    const last = this.deps.ledger.lastScheduledAt(
      home.root,
      agent.entry.name,
      scheduleTriggerKey(trigger)
    );
    if (!last) return this.firstSight(agent, trigger, now);
    const missed = missedOccurrence(trigger, new Date(last), now, this.zone());
    if (!missed) return false;
    claimScheduleSlot(this.deps, this.due, {
      agent,
      trigger,
      now,
      occurrence: missed.occurrence,
      older: missed.skipped,
      fresh: missed.fresh
    });
    return true;
  }

  /**
   * A trigger seen for the first time has nothing to catch up on — except a
   * `once` whose time already passed: it was written for that time. It is
   * claimed if its definition predates the slot, else shown as `missed`.
   */
  private firstSight(agent: ScheduledAgent, trigger: ScheduleTrigger, now: Date): boolean {
    const home = this.deps.home(agent);
    const key = scheduleTriggerKey(trigger);
    const slot =
      trigger.every === "once" ? nextOccurrence(trigger, new Date(0), this.zone()) : null;
    if (!slot || slot.getTime() > now.getTime()) {
      this.deps.ledger.claimSchedule(home.root, agent.entry.name, key, now.toISOString());
      return false;
    }
    const written = this.deps.definitionModifiedAt?.(agent);
    const fresh = written === undefined || written <= slot.getTime();
    claimScheduleSlot(this.deps, this.due, {
      agent,
      trigger,
      now,
      occurrence: slot,
      older: [],
      fresh
    });
    return true;
  }

  /** The timer runs to the earliest next slot, measured from the clock at this moment (a reconcile can take seconds). */
  private arm(agents: ScheduledAgent[]): void {
    const now = Date.now();
    let earliest: number | null = null;
    for (const { entry } of agents) {
      for (const trigger of scheduleTriggers(entry)) {
        const next = nextOccurrence(trigger, new Date(now), this.zone())?.getTime();
        if (next !== undefined && (earliest === null || next < earliest)) earliest = next;
      }
    }
    if (earliest === null) return;
    const delay = Math.min(Math.max(earliest - now, 0), MAX_TIMER_DELAY_MS);
    this.timer = setTimeout(() => void this.refresh(), delay);
    this.timer.unref?.();
  }
}

import {
  IdlePromptForkGate,
  endpointBusyInOtherProcess,
  isSelfHostedProviderUrl
} from "@mokun/runtime";

/** What the queue reads of a job: whose chat it continues and where it is served. */
export interface QueuedFork {
  sessionId: string;
  serving: { gateway: { getEndpointUrl?: () => string | undefined } };
}

interface ForkQueueHost<J extends QueuedFork> {
  isBusy(sessionId: string): boolean;
  anyGenerating(): boolean;
  onActivityChange(listener: () => void): unknown;
  run(job: J, signal: AbortSignal): Promise<void>;
}

/**
 * @provenance cap — how often a fork held back by another runtime's submit on
 * the same self-hosted server looks again; that runtime sends no event here.
 */
const FOREIGN_SUBMIT_RECHECK_MS = 15_000;

/**
 * The fork lane's wait, one job at a time, the newest of a chat in place of its
 * older one. A self-hosted server has one slot for all: its job never runs while
 * any chat of this runtime is mid-run, nor while another Mokun runtime has a
 * submit open there, and a run that starts in another chat puts it back in the
 * queue. A hosted API has no such slot: its job waits for its own chat alone. A
 * conversation that finished meanwhile waits here; its prefix and serving were
 * captured when it finished, so it may already be disposed.
 */
export class IdleForkQueue<J extends QueuedFork> {
  private readonly waiting = new Map<string, J>();
  private readonly gate = new IdlePromptForkGate();
  private running: J | null = null;
  private recheck: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly host: ForkQueueHost<J>) {
    host.onActivityChange(() => this.serve());
  }

  add(job: J | null): void {
    if (!job) return;
    this.waiting.set(job.sessionId, job);
    this.serve();
  }

  /** A run started in `sessionId`: what it would stall, or what it makes stale, stops. */
  runStarted(sessionId: string): void {
    const job = this.running;
    if (!job) return;
    const own = job.sessionId === sessionId;
    if (!own && !sharesSlot(job)) return;
    if (!own && !this.waiting.has(job.sessionId)) this.waiting.set(job.sessionId, job);
    this.gate.abortInFlight();
  }

  private mayRun(job: J): boolean {
    if (!sharesSlot(job)) return !this.host.isBusy(job.sessionId);
    return !this.host.anyGenerating() && !heldElsewhere(job);
  }

  private serve(): void {
    if (this.running || this.waiting.size === 0) return;
    const job = [...this.waiting.values()].find((each) => this.mayRun(each));
    if (!job) return this.lookAgain();
    this.waiting.delete(job.sessionId);
    this.running = job;
    void this.gate
      .runExclusive((signal) => this.host.run(job, signal))
      .catch((error) => console.error("[gui-server] idle fork pass failed:", error))
      .finally(() => {
        this.running = null;
        this.serve();
      });
  }

  private lookAgain(): void {
    if (this.recheck || ![...this.waiting.values()].some(heldElsewhere)) return;
    this.recheck = setTimeout(() => {
      this.recheck = null;
      this.serve();
    }, FOREIGN_SUBMIT_RECHECK_MS);
    this.recheck.unref?.();
  }
}

/** Served by the one slot of a self-hosted server; an unknown address counts as one. */
function sharesSlot(job: QueuedFork): boolean {
  const url = job.serving.gateway.getEndpointUrl?.();
  return !url || isSelfHostedProviderUrl(url);
}

function heldElsewhere(job: QueuedFork): boolean {
  const url = job.serving.gateway.getEndpointUrl?.();
  return url !== undefined && sharesSlot(job) && endpointBusyInOtherProcess(url);
}

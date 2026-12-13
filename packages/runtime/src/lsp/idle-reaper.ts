/**
 * Idle lifetime of one language server.
 *
 * A server that served nothing for its grace is stopped; the client starts it
 * again on the next call, exactly like a cold start. The grace comes from how
 * long this server took to start (a slow start earns a long grace), never from
 * a fixed number. One timer, re-armed on every finished call, unref'd, and
 * cleared by `cancel` — the owner (`LspClient.shutdown`) is stopped through
 * `shutdownWorkspaceLsp` / `shutdownAllLsp`.
 */

/**
 * Idle grace as a multiple of the slowest observed start (the estimator's own 2x headroom is
 * already inside that figure). A restart costs about one start of latency plus a cold index;
 * keeping a resident server costs memory for as long as it idles, so the grace scales the
 * restart price into "how long a pause still counts as the same working session".
 * @provenance design
 */
export const IDLE_GRACE_START_MULTIPLE = 30;

export interface IdleTimers {
  set(callback: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

const realTimers: IdleTimers = {
  set(callback, ms) {
    const handle = setTimeout(callback, ms);
    handle.unref();
    return handle;
  },
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>)
};

export interface IdleReaperHooks {
  /** Idle grace in ms, or undefined while no start has been measured (no reaping then). */
  graceMs(): number | undefined;
  /** The server reports unfinished work (loading, indexing): it is not idle. */
  isBusy(): boolean;
  /** Stop the server; a later call starts it again. */
  reap(): void;
}

export class IdleReaper {
  private inFlight = 0;
  private handle: unknown;
  private armed = false;

  constructor(
    private readonly hooks: IdleReaperHooks,
    private readonly timers: IdleTimers = realTimers
  ) {}

  /** Runs `work` as activity: no reaping while it is pending, a fresh grace after it. */
  async track<T>(work: () => Promise<T>): Promise<T> {
    this.inFlight++;
    this.disarm();
    try {
      return await work();
    } finally {
      this.inFlight--;
      if (this.inFlight === 0 && this.armed) this.arm();
    }
  }

  /** The server is up: start counting its idleness. */
  start(): void {
    this.armed = true;
    if (this.inFlight === 0) this.arm();
  }

  /** The server is stopped (reaped or shut down): no timer until the next `start`. */
  cancel(): void {
    this.armed = false;
    this.disarm();
  }

  private arm(): void {
    this.disarm();
    const grace = this.hooks.graceMs();
    if (grace === undefined) return;
    this.handle = this.timers.set(() => this.onIdle(), grace);
  }

  private disarm(): void {
    if (this.handle === undefined) return;
    this.timers.clear(this.handle);
    this.handle = undefined;
  }

  private onIdle(): void {
    this.handle = undefined;
    if (this.inFlight > 0) return;
    if (this.hooks.isBusy()) {
      this.arm();
      return;
    }
    this.armed = false;
    this.hooks.reap();
  }
}

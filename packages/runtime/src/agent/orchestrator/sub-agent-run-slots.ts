/**
 * The concurrency limit shared by foreground and background sub-agent runs:
 * a run waits for a free slot and can be cancelled while it waits.
 */

export class RunSlots {
  private active = 0;
  private readonly waiters: Array<() => void> = [];

  /** Runs that must finish before a run asking for a slot now can start (0 = it starts at once). */
  runsAhead(limit: number): number {
    return Math.max(0, this.active + this.waiters.length - limit + 1);
  }

  /** False when the run was cancelled while it waited: no slot is held then. */
  async acquire(limit: number, signal: AbortSignal): Promise<boolean> {
    while (this.active >= limit) {
      if (signal.aborted) return false;
      await new Promise<void>((resolve) => {
        const wake = (): void => {
          signal.removeEventListener("abort", wake);
          const queued = this.waiters.indexOf(wake);
          if (queued >= 0) this.waiters.splice(queued, 1);
          resolve();
        };
        this.waiters.push(wake);
        signal.addEventListener("abort", wake, { once: true });
      });
    }
    if (signal.aborted) {
      // Cancelled after `release` woke this run: the free slot goes to the next one.
      if (this.active < limit) this.waiters.shift()?.();
      return false;
    }
    this.active += 1;
    return true;
  }

  release(): void {
    this.active = Math.max(0, this.active - 1);
    this.waiters.shift()?.();
  }
}

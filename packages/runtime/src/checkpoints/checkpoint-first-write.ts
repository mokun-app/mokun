/**
 * Tells listeners that the agent changed something for the first time in a run
 * (one run per user submit), so work that wants the state of the world from
 * just before a turn's changes (the browser pane's "before") has a place to
 * hook in without the write path knowing about it.
 */

import { noteSuppressedError } from "../utils/unknown-error.js";

export class FirstWriteAnnouncer {
  private readonly listeners = new Set<() => void>();
  private announced: string | undefined;

  /** Returns the unsubscribe. */
  listen(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** `runId` is the run the write belongs to; each run is announced once. */
  announce(runId: string | undefined): void {
    if (!runId || runId === this.announced) return;
    this.announced = runId;
    for (const listener of this.listeners) {
      try {
        listener();
      } catch (error) {
        noteSuppressedError("checkpoint-first-write.listener", error, "best-effort");
      }
    }
  }
}

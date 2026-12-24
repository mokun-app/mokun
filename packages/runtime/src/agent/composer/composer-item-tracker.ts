import { noteSuppressedError } from "../../utils/unknown-error.js";

/**
 * Which queued follow-up the composer flush is running, so a client can follow
 * one item by its id: still queued, running as its own turn, or gone. The
 * settle callback fires when that item's own turn ended, before the next
 * queued item starts.
 */
export class ComposerItemTracker {
  private flushing: string | null = null;
  private readonly listeners = new Set<(id: string) => void>();
  private readonly beginListeners = new Set<(id: string) => void>();

  constructor(private readonly queue: () => ReadonlyArray<{ id: string }> | undefined) {}

  /** A flush owns the chat right now (replaces a separate in-flight flag). */
  get active(): boolean {
    return this.flushing !== null;
  }

  phase(id: string): "queued" | "running" | "gone" {
    if ((this.queue() ?? []).some((item) => item.id === id)) return "queued";
    return this.flushing === id ? "running" : "gone";
  }

  begin(id: string): void {
    this.flushing = id;
    for (const listener of this.beginListeners) {
      try {
        listener(id);
      } catch (error) {
        noteSuppressedError("composer-item-tracker.begun", error, "best-effort");
      }
    }
  }

  /** The item's own turn is about to start (every earlier turn of the chat is over). */
  onBegin(listener: (id: string) => void): () => void {
    this.beginListeners.add(listener);
    return () => this.beginListeners.delete(listener);
  }

  /** The flush returned; `sent` is false when the item went back to its queue. */
  end(id: string, sent: boolean): void {
    this.flushing = null;
    if (!sent) return;
    for (const listener of this.listeners) {
      try {
        listener(id);
      } catch (error) {
        noteSuppressedError("composer-item-tracker.settled", error, "best-effort");
      }
    }
  }

  onSettled(listener: (id: string) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

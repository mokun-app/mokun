/**
 * The run a checkpoint manager records into: opening, persisting, pruning and
 * closing it.
 */
import { existsSync } from "node:fs";
import { runHasContent, type CheckpointRunStore } from "./checkpoint-run-store.js";
import type { CheckpointManifest } from "./checkpoint-types.js";

/** Runs kept per conversation. @provenance cap */
const MAX_RUNS = 20;

export class CheckpointActiveRun {
  current: CheckpointManifest | null = null;
  /** Re-bound only when the manager re-roots. */
  store!: CheckpointRunStore;
  /** Strictly monotonic start times — same-millisecond runs must still order deterministically. */
  private lastStartedAt = 0;

  /** Persist the active run and forget it; returns its id when it recorded nothing and left no trace. */
  close(): string | undefined {
    const previous = this.current;
    this.flush();
    let dropped: string | undefined;
    if (previous && !runHasContent(previous)) {
      this.store.remove(previous.runId);
      dropped = previous.runId;
    }
    this.current = null;
    return dropped;
  }

  /** Make a fresh run the active one. */
  open(label: string, sessionId: string): string {
    this.current = this.newManifest(label, sessionId);
    this.prune();
    return this.current.runId;
  }

  prune(): void {
    this.store.prune(MAX_RUNS, undefined, new Set(this.current ? [this.current.runId] : []));
  }

  newManifest(label: string, sessionId: string): CheckpointManifest {
    // Strictly increasing even within the same millisecond — the undo stack
    // (rewindLast/rewindTo) depends on unambiguous startedAt ordering.
    const startedAt = Math.max(Date.now(), this.lastStartedAt + 1);
    this.lastStartedAt = startedAt;
    return {
      runId: `run-${startedAt}-${Math.random().toString(36).slice(2, 6)}`,
      label: label.replace(/\s+/g, " ").trim().slice(0, 120),
      startedAt,
      ...(sessionId ? { sessionId } : {}),
      files: []
    };
  }

  runDir(manifest: CheckpointManifest): string {
    return this.store.runDir(manifest.runId);
  }

  persist(manifest: CheckpointManifest): void {
    if (manifest === this.current) this.flush();
    else this.store.write(manifest);
  }

  /** Persist the active run — or drop its dir once pruning left nothing to restore. */
  flush(): void {
    const manifest = this.current;
    if (!manifest) return;
    try {
      if (runHasContent(manifest)) this.store.write(manifest);
      else if (existsSync(this.runDir(manifest))) this.store.remove(manifest.runId);
    } catch (error) {
      console.warn("[checkpoint] manifest flush failed:", error);
    }
  }
}

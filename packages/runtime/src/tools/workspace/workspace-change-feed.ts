/**
 * One workspace watcher per root, fanned out to every consumer.
 *
 * Class of concern: each feature that needed "tell me when the workspace
 * changed" would open its own recursive watcher (knowledge freshness, GUI
 * explorers). Every watcher costs kernel handles (one per directory where
 * there is no native recursive watch), so every extra consumer would double
 * that pressure for the same events. The feed owns the single watcher,
 * refcounts its subscribers and stops it when the last one leaves.
 *
 * Two views over the same stream:
 *  - `onEvent` — raw add/change/unlink events (knowledge re-indexing).
 *  - `onSettled` — coalesced batches with a monotonic `revision` once the burst
 *    goes quiet (GUI file trees and open editors refresh once per burst, not
 *    once per file of an `npm install`).
 *
 * When the watcher gives up (see `fs-watcher.ts`) the feed does not retry: it
 * settles one `overflow` batch so GUIs reload once, and `watching` turns false.
 */

import path from "node:path";

import { createWorkspaceWatcher, type FsChangeEvent } from "../fs-watcher.js";

/**
 * Quiet period that ends a burst.
 * @provenance design
 */
export const DEFAULT_SETTLE_MS = 150;
/**
 * A continuous burst still settles at least this often.
 * @provenance design
 */
export const DEFAULT_MAX_SETTLE_WAIT_MS = 1_000;
/**
 * Paths carried per settled batch; beyond it `overflow` says "reload all".
 * @provenance cap
 */
export const MAX_SETTLED_PATHS = 200;

export interface WorkspaceChangeBatch {
  revision: number;
  /** Workspace-relative POSIX paths, deduplicated, capped at MAX_SETTLED_PATHS. */
  paths: string[];
  /** True when the burst touched more paths than the batch carries. */
  overflow: boolean;
}

export type WorkspaceWatchSeam = (
  root: string,
  onEvent: (event: FsChangeEvent) => void,
  onDegraded: (error: unknown) => void
) => { stop: () => void };

export interface WorkspaceChangeFeedOptions {
  settleMs?: number;
  maxSettleWaitMs?: number;
  /** Test seam — defaults to the workspace watcher. */
  watch?: WorkspaceWatchSeam;
}

const defaultWatch: WorkspaceWatchSeam = (root, onEvent, onDegraded) => {
  const { stop } = createWorkspaceWatcher(root, onEvent, { onDegraded });
  return { stop };
};

export class WorkspaceChangeFeed {
  private readonly eventListeners = new Set<(event: FsChangeEvent) => void>();
  private readonly settledListeners = new Set<(batch: WorkspaceChangeBatch) => void>();
  private readonly pending = new Set<string>();
  private pendingOverflow = false;
  private settleTimer: ReturnType<typeof setTimeout> | null = null;
  private burstStartedAt = 0;
  private watcherStop: (() => void) | null = null;
  private degraded = false;
  private currentRevision = 0;
  private readonly settleMs: number;
  private readonly maxSettleWaitMs: number;
  private readonly watch: WorkspaceWatchSeam;

  constructor(
    readonly root: string,
    options: WorkspaceChangeFeedOptions = {}
  ) {
    this.settleMs = options.settleMs ?? DEFAULT_SETTLE_MS;
    this.maxSettleWaitMs = options.maxSettleWaitMs ?? DEFAULT_MAX_SETTLE_WAIT_MS;
    this.watch = options.watch ?? defaultWatch;
  }

  /** Settled revision — bumps once per burst, starts at 0. */
  get revision(): number {
    return this.currentRevision;
  }

  /** False when no watcher runs: nobody subscribed yet, or it gave up. */
  get watching(): boolean {
    return this.watcherStop !== null && !this.degraded;
  }

  get subscriberCount(): number {
    return this.eventListeners.size + this.settledListeners.size;
  }

  onEvent(listener: (event: FsChangeEvent) => void): () => void {
    this.eventListeners.add(listener);
    this.ensureWatching();
    return () => {
      this.eventListeners.delete(listener);
      this.stopIfIdle();
    };
  }

  onSettled(listener: (batch: WorkspaceChangeBatch) => void): () => void {
    this.settledListeners.add(listener);
    this.ensureWatching();
    return () => {
      this.settledListeners.delete(listener);
      this.stopIfIdle();
    };
  }

  /**
   * Report paths a writer inside this process just changed. The watcher sees
   * them too, but only after the filesystem reports them; callers that know
   * better (the GUI file operations) settle the tree without waiting for it.
   */
  notifyChanged(paths: Iterable<string>): void {
    for (const changed of paths) this.enqueue(changed);
  }

  stop(): void {
    this.eventListeners.clear();
    this.settledListeners.clear();
    this.stopWatcher();
  }

  private ensureWatching(): void {
    if (this.watcherStop) return;
    try {
      this.degraded = false;
      this.watcherStop = this.watch(
        this.root,
        (event) => this.receive(event),
        () => this.onWatcherDegraded()
      ).stop;
    } catch (error) {
      console.warn("[workspace-change-feed] watcher failed to start:", error);
      this.watcherStop = null;
    }
  }

  private onWatcherDegraded(): void {
    this.degraded = true;
    this.pendingOverflow = true;
    this.scheduleSettle();
  }

  private stopIfIdle(): void {
    if (this.subscriberCount === 0) this.stopWatcher();
  }

  private stopWatcher(): void {
    this.watcherStop?.();
    this.watcherStop = null;
    if (this.settleTimer) clearTimeout(this.settleTimer);
    this.settleTimer = null;
    this.pending.clear();
    this.pendingOverflow = false;
  }

  private receive(event: FsChangeEvent): void {
    for (const listener of this.eventListeners) {
      try {
        listener(event);
      } catch (error) {
        console.warn("[workspace-change-feed] event listener failed:", error);
      }
    }
    this.enqueue(event.path);
  }

  private enqueue(changedPath: string): void {
    const rel = toWorkspaceRelative(this.root, changedPath);
    if (rel === null) return;
    if (this.pending.size < MAX_SETTLED_PATHS) this.pending.add(rel);
    else if (!this.pending.has(rel)) this.pendingOverflow = true;
    this.scheduleSettle();
  }

  private scheduleSettle(): void {
    const now = Date.now();
    if (!this.settleTimer) this.burstStartedAt = now;
    else clearTimeout(this.settleTimer);
    const waited = now - this.burstStartedAt;
    const delay = Math.max(0, Math.min(this.settleMs, this.maxSettleWaitMs - waited));
    this.settleTimer = setTimeout(() => this.settle(), delay);
    this.settleTimer.unref?.();
  }

  private settle(): void {
    this.settleTimer = null;
    if (this.pending.size === 0 && !this.pendingOverflow) return;
    this.currentRevision += 1;
    const batch: WorkspaceChangeBatch = {
      revision: this.currentRevision,
      paths: [...this.pending].sort(),
      overflow: this.pendingOverflow
    };
    this.pending.clear();
    this.pendingOverflow = false;
    for (const listener of this.settledListeners) {
      try {
        listener(batch);
      } catch (error) {
        console.warn("[workspace-change-feed] settled listener failed:", error);
      }
    }
  }
}

/** The watcher reports paths relative to the root; absolute paths are normalized too. */
function toWorkspaceRelative(root: string, changedPath: string): string | null {
  const rel = path.isAbsolute(changedPath) ? path.relative(root, changedPath) : changedPath;
  const posix = rel.replace(/\\/g, "/").replace(/^\.\/+/, "");
  if (posix === "" || posix === "." || posix.startsWith("../")) return null;
  return posix;
}

const feeds = new Map<string, WorkspaceChangeFeed>();

/**
 * The process-wide feed for `root`. Subscribing starts its watcher; the last
 * unsubscribe stops it, so an acquired-but-unused feed costs nothing.
 */
export function workspaceChangeFeed(root: string): WorkspaceChangeFeed {
  const key = path.resolve(root);
  let feed = feeds.get(key);
  if (!feed) {
    feed = new WorkspaceChangeFeed(key);
    feeds.set(key, feed);
  }
  return feed;
}

/** Stops every watcher the registry owns (hosts call `disposeRuntimeProcessResources`). */
export function stopAllWorkspaceChangeFeeds(): void {
  for (const feed of feeds.values()) feed.stop();
  feeds.clear();
}

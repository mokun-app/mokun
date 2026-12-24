/**
 * Owns knowledge-index freshness for a workspace.
 *
 * Retrieval must not buy its own freshness: a full `sync()` before every
 * `search_project_knowledge` call would make the *first* semantic lookup cost
 * a full directory walk plus stat-per-file. That would make the cheapest rung on the
 * discovery ladder feel like the most expensive one, and a small model that
 * pays that once goes back to `ls` + read for the rest of the session.
 *
 * Freshness is a background concern, so it lives here: a watcher reports the
 * paths that actually changed, and only those are re-indexed. Search then does
 * nothing but search. A slow full reconcile still runs, because a watcher can
 * miss events (editor atomic saves, branch switches, dropped FS notifications)
 * and a silently stale index is the failure this service exists to prevent.
 */

import path from "node:path";

import { workspaceChangeFeed } from "../tools/workspace/workspace-change-feed.js";
import { logRuntimeEvent } from "../utils/runtime-log.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { KnowledgeWorkerCrashedError } from "./project-knowledge-errors.js";
import type { KnowledgeIndex } from "./project-knowledge-index-types.js";
import {
  FolderIndexProgressTracker,
  type FolderIndexProgress
} from "./project-knowledge-progress.js";
import type { ProjectKnowledgeSource } from "./project-knowledge-types.js";

/**
 * Coalesce a burst of writes (a formatter, a branch switch) into one pass.
 * @provenance design
 */
export const DEFAULT_KNOWLEDGE_DEBOUNCE_MS = 750;
/**
 * Backstop for events the watcher never delivered.
 * @provenance design
 */
export const DEFAULT_KNOWLEDGE_RECONCILE_MS = 15 * 60 * 1000;
/**
 * Boot delay before the first full pass, so startup is not blocked by it.
 * @provenance design
 */
export const DEFAULT_KNOWLEDGE_INITIAL_SYNC_MS = 5_000;
/**
 * A burst larger than this is a branch switch or a dependency install, not
 * editing. Reconciling once beats re-indexing thousands of paths one by one.
 * @provenance design
 */
export const MAX_TARGETED_PATHS_PER_PASS = 200;

export interface ProjectKnowledgeFreshnessOptions {
  workspaceRoot: string;
  index: Pick<KnowledgeIndex, "sync" | "syncPaths"> &
    Partial<Pick<KnowledgeIndex, "pruneOutside" | "clear" | "isPaused" | "setPaused">>;
  /** Sources differ per surface (chat docs vs. workspace code) and can change. */
  getSources: () => ProjectKnowledgeSource[];
  /**
   * Directories to watch besides the workspace root (the chat's granted
   * folders). Re-read on `sourcesChanged()`.
   */
  getWatchRoots?: () => string[];
  /** Folder index progress for clients (runtime-owned scalar). */
  onProgress?: (progress: FolderIndexProgress) => void;
  /**
   * Every folder some chat or project still refers to, including the ones that
   * are not active right now. After a full reconcile the index drops the files
   * under none of them. `null` = not known, an empty list = implausible: both
   * mean never prune.
   */
  getRetainedRoots?: () => string[] | null;
  /** Files per reconcile pass (chat folders may hold thousands). */
  maxFiles?: number;
  debounceMs?: number;
  reconcileIntervalMs?: number;
  initialSyncDelayMs?: number;
  onError?: (error: unknown) => void;
  /** Test seam — defaults to the shared workspace change feed. */
  watch?: (
    root: string,
    onEvent: (event: { event: string; path: string }) => void
  ) => { stop: () => void };
}

export class ProjectKnowledgeFreshnessService {
  private readonly options: Required<
    Pick<
      ProjectKnowledgeFreshnessOptions,
      "debounceMs" | "reconcileIntervalMs" | "initialSyncDelayMs"
    >
  > &
    ProjectKnowledgeFreshnessOptions;
  private readonly dirty = new Set<string>();
  private watcherStop: (() => void) | null = null;
  private readonly rootWatchers = new Map<string, () => void>();
  private readonly priority = new Set<string>();
  private paused = false;
  /** The pause is settled: loaded from the index, or chosen by the user before that finished. */
  private pauseKnown = false;
  private readonly pauseLoaded: Promise<void>;
  private resumeWaiters: Array<() => void> = [];
  private readonly tracker: FolderIndexProgressTracker | null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private reconcileTimer: ReturnType<typeof setInterval> | null = null;
  private initialTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<void> | null = null;
  private needsReconcile = false;
  private stopped = false;

  constructor(options: ProjectKnowledgeFreshnessOptions) {
    this.options = {
      debounceMs: DEFAULT_KNOWLEDGE_DEBOUNCE_MS,
      reconcileIntervalMs: DEFAULT_KNOWLEDGE_RECONCILE_MS,
      initialSyncDelayMs: DEFAULT_KNOWLEDGE_INITIAL_SYNC_MS,
      ...options
    };
    this.tracker = options.onProgress ? new FolderIndexProgressTracker(options.onProgress) : null;
    // A pause outlives the process: the user's "stop" holds until they resume.
    this.pauseLoaded = this.loadPersistedPause();
  }

  /** The latest folder index progress (idle before the first pass). */
  progress(): FolderIndexProgress | null {
    return this.tracker?.snapshot() ?? null;
  }

  /** The sources this service keeps fresh right now (the index overview lists them). */
  sources(): ProjectKnowledgeSource[] {
    return this.options.getSources();
  }

  /**
   * The source set changed (a folder was attached or removed): watch the new
   * roots and index right away instead of waiting for the reconcile timer.
   */
  sourcesChanged(): void {
    this.refreshRootWatchers();
    this.needsReconcile = true;
    this.scheduleDrain();
  }

  /** Files a query or ref touched: index them before the rest of the queue. */
  prioritize(paths: Iterable<string>): void {
    for (const p of paths) this.priority.add(path.resolve(p));
  }

  /**
   * While paused no pass starts (no walk, no targeted index); changed paths and
   * a pending reconcile queue up. Resuming lets a held pass go on, or starts a
   * full reconcile that also drains the queue.
   */
  setPaused(paused: boolean): void {
    // A choice made before the stored pause arrived outranks it.
    const known = this.pauseKnown;
    this.pauseKnown = true;
    if (this.paused === paused && known) return;
    this.paused = paused;
    this.persistPause(paused);
    this.tracker?.setPaused(paused);
    if (paused) return;
    for (const resolve of this.resumeWaiters.splice(0)) resolve();
    if (!this.running) this.needsReconcile = true;
    this.scheduleDrain();
  }

  isPaused(): boolean {
    return this.paused;
  }

  /**
   * Empty the index. Indexing stays paused (persisted) until the user resumes,
   * or `rebuild` resumes at once and starts a full pass.
   */
  async clearIndex(options: { rebuild: boolean }): Promise<void> {
    const { index } = this.options;
    if (!index.clear) throw new Error("this index cannot be cleared");
    this.setPaused(true);
    await index.clear();
    this.tracker?.reset();
    this.tracker?.setPaused(true);
    if (!options.rebuild) return;
    this.setPaused(false);
    this.sourcesChanged();
  }

  private async loadPersistedPause(): Promise<void> {
    let stored = false;
    try {
      stored = (await this.options.index.isPaused?.()) ?? false;
    } catch (error) {
      noteSuppressedError("project-knowledge-freshness.readPause", error, "probe");
    }
    if (this.pauseKnown) return;
    this.pauseKnown = true;
    if (!stored) return;
    this.paused = true;
    this.tracker?.setPaused(true);
  }

  private persistPause(paused: boolean): void {
    void (async () => {
      try {
        await this.options.index.setPaused?.(paused);
      } catch (error) {
        noteSuppressedError("project-knowledge-freshness.persistPause", error, "best-effort");
      }
    })();
  }

  private refreshRootWatchers(): void {
    const watch = this.options.watch ?? defaultWatch;
    const wanted = new Set(
      (this.options.getWatchRoots?.() ?? [])
        .map((root) => path.resolve(root))
        .filter((root) => root !== path.resolve(this.options.workspaceRoot))
    );
    for (const [root, stop] of this.rootWatchers) {
      if (!wanted.has(root)) {
        stop();
        this.rootWatchers.delete(root);
      }
    }
    for (const root of wanted) {
      if (this.rootWatchers.has(root)) continue;
      try {
        const handle = watch(root, (event) =>
          this.onFsEvent(event.event, path.resolve(root, event.path))
        );
        this.rootWatchers.set(root, handle.stop);
      } catch (error) {
        this.options.onError?.(error);
      }
    }
  }

  start(): void {
    if (this.watcherStop || this.stopped) return;
    const watch = this.options.watch ?? defaultWatch;
    try {
      const handle = watch(this.options.workspaceRoot, (event) => {
        this.onFsEvent(event.event, event.path);
      });
      this.watcherStop = handle.stop;
    } catch (error) {
      // No watcher: the reconcile interval below is the whole freshness story.
      this.options.onError?.(error);
    }
    this.refreshRootWatchers();

    this.initialTimer = setTimeout(() => {
      this.needsReconcile = true;
      void this.drain();
    }, this.options.initialSyncDelayMs);
    this.initialTimer.unref?.();

    this.reconcileTimer = setInterval(() => {
      this.needsReconcile = true;
      void this.drain();
    }, this.options.reconcileIntervalMs);
    this.reconcileTimer.unref?.();
  }

  stop(): void {
    this.stopped = true;
    this.watcherStop?.();
    this.watcherStop = null;
    for (const stop of this.rootWatchers.values()) stop();
    this.rootWatchers.clear();
    // Release a held pass without touching the persisted pause.
    this.paused = false;
    for (const resolve of this.resumeWaiters.splice(0)) resolve();
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    if (this.reconcileTimer) clearInterval(this.reconcileTimer);
    if (this.initialTimer) clearTimeout(this.initialTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.debounceTimer = null;
    this.reconcileTimer = null;
    this.initialTimer = null;
  }

  /**
   * Report paths the agent itself just wrote. The watcher would see these too,
   * but only after its write-settle delay — and the turn that wrote a file is
   * usually the one that searches for it next.
   */
  notifyChanged(paths: Iterable<string>): void {
    for (const p of paths) this.markDirty(p);
    this.scheduleDrain();
  }

  /** Process everything pending right now and await it (tests, shutdown). */
  async flush(): Promise<void> {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    await this.drain();
    await this.running;
  }

  private onFsEvent(event: string, relativePath: string): void {
    if (event === "addDir") return;
    if (event === "unlinkDir") {
      // A removed directory has no per-file events; let the reconcile settle it.
      this.needsReconcile = true;
      this.scheduleDrain();
      return;
    }
    this.markDirty(relativePath);
    this.scheduleDrain();
  }

  private markDirty(candidate: string): void {
    const absolute = path.isAbsolute(candidate)
      ? candidate
      : path.resolve(this.options.workspaceRoot, candidate);
    this.dirty.add(absolute);
    if (this.dirty.size > MAX_TARGETED_PATHS_PER_PASS) {
      this.dirty.clear();
      this.needsReconcile = true;
    }
  }

  private scheduleDrain(): void {
    if (this.stopped) return;
    if (this.debounceTimer) return;
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.drain();
    }, this.options.debounceMs);
    this.debounceTimer.unref?.();
  }

  private async drain(): Promise<void> {
    if (this.running) {
      // A pass is in flight; its tail re-checks for work queued meanwhile.
      return this.running;
    }
    this.running = this.runPass().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async runPass(): Promise<void> {
    await this.pauseLoaded;
    while (!this.stopped && !this.paused && (this.needsReconcile || this.dirty.size > 0)) {
      const sources = this.options.getSources();
      const reconcile = this.needsReconcile;
      const paths = [...this.dirty];
      this.needsReconcile = false;
      this.dirty.clear();

      if (sources.length === 0) continue;
      try {
        if (reconcile) {
          // Vectors drain in the background: a watcher edit must not wait for
          // an hour-long backfill to become searchable.
          await loggedPass("reconcile", () =>
            this.options.index.sync(sources, {
              ...(this.options.maxFiles ? { maxFiles: this.options.maxFiles } : {}),
              ...(this.tracker ? { progress: this.tracker } : {}),
              waitForVectors: false,
              control: {
                waitIfPaused: async () => {
                  if (this.paused) {
                    await new Promise<void>((resolve) => this.resumeWaiters.push(resolve));
                  }
                  return new Set(this.priority);
                }
              }
            })
          );
          this.priority.clear();
          await this.pruneOrphans(sources);
        } else {
          await this.options.index.syncPaths(paths, sources, { waitForVectors: false });
        }
      } catch (error) {
        this.options.onError?.(error);
        if (error instanceof KnowledgeWorkerCrashedError) {
          this.reconcileAfterCrash(error.restartInMs);
          return;
        }
      }
    }
  }

  /** The pass was lost with the index worker (the paths it carried were already taken off the queue): reconcile once it is back. */
  private reconcileAfterCrash(restartInMs: number): void {
    this.needsReconcile = true;
    if (this.stopped || this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.drain();
    }, restartInMs);
    this.retryTimer.unref?.();
  }

  /** The live sources count as retained whatever the caller listed. */
  private async pruneOrphans(sources: readonly ProjectKnowledgeSource[]): Promise<void> {
    const retained = this.options.getRetainedRoots?.();
    if (!retained || retained.length === 0 || !this.options.index.pruneOutside) return;
    await this.options.index.pruneOutside([...retained, ...sources.map((source) => source.path)]);
  }
}

/** A full index pass with a start and a finish line, so a slow reconcile lines up with a latency outlier. */
async function loggedPass<T>(kind: string, run: () => Promise<T>): Promise<T> {
  const started = performance.now();
  logRuntimeEvent("project-knowledge", `${kind} start`);
  try {
    return await run();
  } finally {
    logRuntimeEvent("project-knowledge", `${kind} done`, {
      ms: Math.round(performance.now() - started)
    });
  }
}

/** Shares the process-wide workspace watcher with every other consumer. */
function defaultWatch(
  root: string,
  onEvent: (event: { event: string; path: string }) => void
): { stop: () => void } {
  const stop = workspaceChangeFeed(root).onEvent((event) => {
    onEvent({ event: event.event, path: event.path });
  });
  return { stop };
}

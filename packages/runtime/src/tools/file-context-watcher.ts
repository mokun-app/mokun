import type { FSWatcher } from "chokidar";
import chokidar from "chokidar";
import path from "node:path";
import type { ReadStateTracker } from "./workspace-write/guards.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

/**
 * How long a path stays marked as written by the agent: the watcher's change event for that
 * write arrives within this window and is not an external edit.
 * @provenance design
 */
const AGENT_EDIT_ECHO_WINDOW_MS = 500;

/**
 * Cap per-file chokidar watchers — an uncapped set would register one per read forever.
 * @provenance cap
 */
export const DEFAULT_MAX_WATCHED_FILES = 64;

/**
 * The read trackers of every session working in one root. Each session has
 * its own record of what IT has seen: another session's write is an external
 * change for everyone else, never a read that unlocks their next edit.
 */
export interface SessionReadTrackers {
  /** The tracker of one session (created on first use). */
  tracker(sessionKey: string): ReadStateTracker;
  entries(): Iterable<[string, ReadStateTracker]>;
}

/** A root with exactly one tracker — hosts and tests without sessions. */
export function singleSessionReadTrackers(tracker: ReadStateTracker): SessionReadTrackers {
  return { tracker: () => tracker, entries: () => [["", tracker]] };
}

/**
 * Per-file watcher for external edits — mirrors Dirac's FileContextTracker.
 *
 * Watchers are LRU-evicted so long agent sessions cannot accumulate hundreds
 * of chokidar handles (Jetsam/OOM on macOS). Stale-edit protection still
 * relies primarily on ReadStateTracker mtime checks.
 */
export class FileContextWatcher {
  private readonly watchers = new Map<string, FSWatcher>();
  /** abs path → the session whose own write the next change event is. */
  private readonly recentlyEditedByAgent = new Map<string, string>();

  constructor(
    private readonly workspaceRoot: string,
    private readonly sessions: SessionReadTrackers,
    private readonly maxWatchedFiles = DEFAULT_MAX_WATCHED_FILES
  ) {}

  /** Active chokidar watcher count (for diagnostics and tests). */
  get activeWatcherCount(): number {
    return this.watchers.size;
  }

  watchFile(relativePath: string): void {
    const absPath = path.resolve(this.workspaceRoot, relativePath);
    if (this.watchers.has(absPath)) {
      this.touchWatched(absPath);
      return;
    }

    while (this.watchers.size >= this.maxWatchedFiles) {
      this.evictOldestWatcher();
    }

    try {
      const watcher = chokidar.watch(absPath, {
        persistent: true,
        ignoreInitial: true,
        atomic: true,
        awaitWriteFinish: { stabilityThreshold: 100, pollInterval: 100 }
      });

      watcher.on("change", () => {
        const editor = this.recentlyEditedByAgent.get(absPath);
        this.recentlyEditedByAgent.delete(absPath);
        for (const [sessionKey, tracker] of this.sessions.entries()) {
          if (sessionKey !== editor) tracker.markExternalModification(absPath);
        }
      });

      this.watchers.set(absPath, watcher);
    } catch (error) {
      // Non-fatal — the content-hash / mtime guard still applies without a watcher.
      console.debug(`[file-context] cannot watch ${relativePath}: ${unknownErrorMessage(error)}`);
    }
  }

  /** `sessionKey` wrote the file: its own change event is not external — for it. */
  notifyAgentEdit(relativePath: string, sessionKey = ""): void {
    const absPath = path.resolve(this.workspaceRoot, relativePath);
    this.recentlyEditedByAgent.set(absPath, sessionKey);
    this.sessions.tracker(sessionKey).clearExternalModification(absPath);
    setTimeout(() => {
      if (this.recentlyEditedByAgent.get(absPath) === sessionKey) {
        this.recentlyEditedByAgent.delete(absPath);
      }
    }, AGENT_EDIT_ECHO_WINDOW_MS);
  }

  stop(): void {
    for (const watcher of this.watchers.values()) {
      void watcher.close();
    }
    this.watchers.clear();
    this.recentlyEditedByAgent.clear();
  }

  private touchWatched(absPath: string): void {
    const watcher = this.watchers.get(absPath);
    if (!watcher) return;
    this.watchers.delete(absPath);
    this.watchers.set(absPath, watcher);
  }

  private evictOldestWatcher(): void {
    const oldest = this.watchers.keys().next().value;
    if (oldest === undefined) return;
    const watcher = this.watchers.get(oldest);
    this.watchers.delete(oldest);
    void watcher?.close();
  }
}

const watchersByRoot = new Map<string, FileContextWatcher>();

function resolveWorkspaceKey(workspaceRoot: string): string {
  return path.resolve(workspaceRoot);
}

export function getFileContextWatcher(
  workspaceRoot: string,
  sessions: SessionReadTrackers
): FileContextWatcher {
  const key = resolveWorkspaceKey(workspaceRoot);
  let watcher = watchersByRoot.get(key);
  if (!watcher) {
    watcher = new FileContextWatcher(workspaceRoot, sessions);
    watchersByRoot.set(key, watcher);
  }
  return watcher;
}

/** Stop every pooled file-context watcher (hosts call `disposeRuntimeProcessResources`). */
export function stopAllFileContextWatchers(): void {
  for (const watcher of watchersByRoot.values()) {
    watcher.stop();
  }
  watchersByRoot.clear();
}

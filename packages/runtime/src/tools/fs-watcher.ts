/**
 * Workspace file watcher.
 *
 * Emits external file changes so the agent and the GUIs can react to edits
 * made outside their own tool calls. One handle per tree where the platform
 * has a native recursive watch (macOS FSEvents, Windows), one per directory
 * elsewhere (`fs-watcher-walk.ts`) — never one per file: a large repository
 * would exhaust the process's file descriptors.
 *
 * Any watcher error (EMFILE, ENOSPC, EACCES, …) or an over-budget tree
 * degrades the watcher once: every handle is closed, the error is reported and
 * the watcher stays stopped. Consumers survive without it (the knowledge
 * freshness reconcile covers the gap), so nothing retries.
 */

import { statSync } from "node:fs";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";
import {
  createTickDedupe,
  defaultFsWatch,
  type FsChangeEvent,
  type FsWatchFn,
  type WatchBackend,
  type WatchBackendHandle
} from "./fs-watcher-backend.js";
import { startFileBackend, startNativeBackend } from "./fs-watcher-native.js";
import { directoryWatchBudget, startWalkBackend } from "./fs-watcher-walk.js";
import {
  createWatchNoiseFilter,
  NO_WATCH_NOISE,
  type IgnoredDirectoryLoader,
  type WatchNoiseFilter
} from "../workspace/watch-noise-path.js";

export type { FsChangeEvent, FsWatchFn } from "./fs-watcher-backend.js";

export type WatchBackendKind = "native" | "walk";

export interface WorkspaceWatcherOptions {
  /** Test seam — defaults to `fs.watch`. */
  watch?: FsWatchFn;
  /** Defaults to the platform's: native recursive on macOS and Windows, a directory walk elsewhere. */
  backend?: WatchBackendKind;
  /** Test seam — production derives it from the kernel limit. Directory-watch budget of the walk backend; defaults to a share of the kernel limit. */
  maxDirectoryWatches?: number;
  /** Test seam — defaults to the workspace's gitignored directories (`git ls-files`). */
  loadIgnoredDirectories?: IgnoredDirectoryLoader;
  /** Called once when the watcher gave up; it does not come back. */
  onDegraded?: (error: unknown) => void;
}

export interface WorkspaceWatcherState {
  /** False once stopped or degraded. */
  readonly watching: boolean;
  /**
   * Settles once the gitignored directories are loaded and the initial watches
   * are in place (never rejects); events before then judge by name only, and
   * changes made before the watches exist are not reported.
   */
  readonly ready: Promise<void>;
}

export function defaultBackendKind(platform: NodeJS.Platform = process.platform): WatchBackendKind {
  return platform === "darwin" || platform === "win32" ? "native" : "walk";
}

/** A root that is not a directory (a file, or not there yet) is watched through its parent. */
function isDirectoryRoot(root: string): boolean {
  try {
    return statSync(root).isDirectory();
  } catch (error) {
    noteSuppressedError("fs-watcher.root", error, "probe");
    return false;
  }
}

function pickBackend(directory: boolean, options: WorkspaceWatcherOptions): WatchBackend {
  if (!directory) return startFileBackend;
  const kind = options.backend ?? defaultBackendKind();
  if (kind === "native") return startNativeBackend;
  return startWalkBackend(options.maxDirectoryWatches ?? directoryWatchBudget());
}

/**
 * Watch a workspace directory (or a single file) for changes. Events carry
 * paths relative to `root`; bursts are not settled here (the change feed does).
 */
export function createWorkspaceWatcher(
  rootPath: string,
  onEvent?: (event: FsChangeEvent) => void,
  options: WorkspaceWatcherOptions = {}
): { watcher: WorkspaceWatcherState; stop: () => void } {
  const root = path.resolve(rootPath);
  const dedupe = createTickDedupe();
  let status: "watching" | "stopped" | "degraded" = "watching";
  let backend: WatchBackendHandle | null = null;

  const closeBackend = (): void => {
    const open = backend;
    backend = null;
    try {
      open?.close();
    } catch (error) {
      noteSuppressedError("fs-watcher.close", error, "best-effort");
    }
  };
  const settle = (to: "stopped" | "degraded"): boolean => {
    if (status !== "watching") return false;
    status = to;
    closeBackend();
    return true;
  };
  const fail = (error: unknown): void => {
    if (!settle("degraded")) return;
    noteSuppressedError("fs-watcher", error, "best-effort");
    options.onDegraded?.(error);
  };
  const emit = (event: FsChangeEvent): void => {
    if (status !== "watching" || !dedupe(event)) return;
    try {
      onEvent?.(event);
    } catch (error) {
      noteSuppressedError("fs-watcher.listener", error, "best-effort");
    }
  };

  const directory = isDirectoryRoot(root);
  const noise: WatchNoiseFilter = directory
    ? createWatchNoiseFilter(root, options.loadIgnoredDirectories)
    : NO_WATCH_NOISE;
  const started = pickBackend(
    directory,
    options
  )({
    root,
    noise,
    watch: options.watch ?? defaultFsWatch,
    emit,
    fail
  });
  if (status === "watching") backend = started;
  else started.close();

  return {
    watcher: {
      get watching() {
        return status === "watching";
      },
      ready: Promise.all([noise.loaded, started.ready]).then(() => undefined)
    },
    stop: () => void settle("stopped")
  };
}

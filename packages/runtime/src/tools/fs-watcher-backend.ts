/**
 * Shared contract of the workspace watcher backends (`fs-watcher-native.ts`,
 * `fs-watcher-walk.ts`): the injectable `fs.watch`, one raw-event → change
 * mapping and the per-tick de-duplication. The public entry is `fs-watcher.ts`.
 */

import { lstatSync, watch as nodeWatch } from "node:fs";

import { noteSuppressedError } from "../utils/unknown-error.js";
import type { WatchNoiseFilter } from "../workspace/watch-noise-path.js";

export interface FsChangeEvent {
  event: "add" | "change" | "unlink" | "addDir" | "unlinkDir";
  path: string; // relative to workspace root
}

export interface FsWatchHandle {
  close(): void;
  on(event: "error", listener: (error: Error) => void): unknown;
}

/** The subset of `fs.watch` the backends use — the seam tests inject a failing one through. */
export type FsWatchFn = (
  target: string,
  options: { recursive?: boolean },
  listener: (eventType: string, filename: string | null) => void
) => FsWatchHandle;

export const defaultFsWatch: FsWatchFn = (target, options, listener) =>
  nodeWatch(target, { recursive: options.recursive, persistent: false }, (eventType, filename) =>
    listener(eventType, filename === null ? null : String(filename))
  );

export interface WatchBackendContext {
  /** Absolute watch root. */
  root: string;
  noise: WatchNoiseFilter;
  watch: FsWatchFn;
  emit: (event: FsChangeEvent) => void;
  /** Degrades the whole watcher: the caller closes every handle and stays stopped. */
  fail: (error: unknown) => void;
}

export interface WatchBackendHandle {
  /** Idempotent. */
  close(): void;
  /** Settles once every watch the backend will start with is in place (never rejects). */
  readonly ready: Promise<void>;
}

export type WatchBackend = (context: WatchBackendContext) => WatchBackendHandle;

export type PathKind = "file" | "directory";

/** `null` when the path is gone. */
export function statKind(absPath: string): PathKind | null {
  try {
    return lstatSync(absPath).isDirectory() ? "directory" : "file";
  } catch (error) {
    noteSuppressedError("fs-watcher-backend.stat", error, "probe");
    return null;
  }
}

/**
 * `fs.watch` reports only `rename` (appeared / vanished / moved) and `change`
 * (content); what happened is decided by looking at the path. A directory's
 * own `change` carries nothing the entries inside do not say. FSEvents (the
 * macOS recursive watch) reports even a plain write as `rename`, so `add`
 * means "this file was written or appeared"; every consumer treats `add` and
 * `change` alike.
 */
export function mapRawEvent(
  eventType: string,
  kind: PathKind | null,
  wasDirectory: boolean
): FsChangeEvent["event"] | null {
  if (kind === null) return wasDirectory ? "unlinkDir" : "unlink";
  if (kind === "directory") return eventType === "rename" ? "addDir" : null;
  return eventType === "rename" ? "add" : "change";
}

/** True once per (event, path) until the current fs callback tick is over. */
export function createTickDedupe(): (event: FsChangeEvent) => boolean {
  const seen = new Set<string>();
  return (event) => {
    const key = `${event.event}\u0000${event.path}`;
    if (seen.has(key)) return false;
    if (seen.size === 0) setImmediate(() => seen.clear()).unref?.();
    seen.add(key);
    return true;
  };
}

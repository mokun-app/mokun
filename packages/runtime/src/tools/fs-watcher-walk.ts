/**
 * Directory-walk backend (Linux and anything without a native recursive
 * watch): one non-recursive `fs.watch` per directory, noise directories never
 * entered. Node's own recursive mode on Linux walks the tree in JS and cannot
 * skip subtrees, so this walker owns the traversal.
 *
 * Every directory costs one kernel watch, a limit shared with the user's other
 * tools. When the tree needs more than the budget the watcher degrades instead
 * of covering part of the workspace — no watcher beats a silently incomplete one.
 */

import { readFileSync } from "node:fs";
import { readdir } from "node:fs/promises";
import path from "node:path";

import { isMissingPathError, noteSuppressedError } from "../utils/unknown-error.js";
import {
  mapRawEvent,
  statKind,
  type FsWatchHandle,
  type WatchBackend,
  type WatchBackendContext,
  type WatchBackendHandle
} from "./fs-watcher-backend.js";
import { GITIGNORE_FILE_NAME } from "./fs-watcher-native.js";

const INOTIFY_LIMIT_FILE = "/proc/sys/fs/inotify/max_user_watches";

/**
 * Share of the per-user inotify watch limit one workspace watcher may take;
 * editors, dev servers and the other roots of this process need the rest.
 * @provenance design
 */
const INOTIFY_WATCH_SHARE = 0.5;

/**
 * Budget when the kernel limit is unreadable: the inotify default before Linux
 * 5.11 (8192) halved by the share above.
 * @provenance external
 */
const FALLBACK_DIRECTORY_WATCH_BUDGET = 4_096;

export class WatchBudgetError extends Error {
  readonly code = "EWATCHBUDGET";
  constructor(budget: number) {
    super(`workspace needs more than ${budget} directory watches`);
    this.name = "WatchBudgetError";
  }
}

/** Directory watches one watcher may hold, derived from the kernel limit. */
export function directoryWatchBudget(limitFile = INOTIFY_LIMIT_FILE): number {
  try {
    const limit = Number.parseInt(readFileSync(limitFile, "utf8").trim(), 10);
    if (Number.isFinite(limit) && limit > 0) return Math.floor(limit * INOTIFY_WATCH_SHARE);
  } catch (error) {
    noteSuppressedError("fs-watcher-walk.inotify-limit", error, "probe");
  }
  return FALLBACK_DIRECTORY_WATCH_BUDGET;
}

class DirectoryWalker {
  private readonly watches = new Map<string, FsWatchHandle>();
  private closed = false;

  constructor(
    private readonly context: WatchBackendContext,
    private readonly budget: number
  ) {}

  async start(): Promise<void> {
    await this.context.noise.loaded;
    await this.addTree(this.context.root, false);
  }

  close(): void {
    this.closed = true;
    for (const handle of this.watches.values()) this.closeHandle(handle);
    this.watches.clear();
  }

  private closeHandle(handle: FsWatchHandle): void {
    try {
      handle.close();
    } catch (error) {
      noteSuppressedError("fs-watcher-walk.close", error, "best-effort");
    }
  }

  /** Watches `dir` and every directory below it that is not noise; `announce` reports what it finds. */
  private async addTree(dir: string, announce: boolean): Promise<void> {
    const queue = [dir];
    for (let current = queue.shift(); current !== undefined; current = queue.shift()) {
      if (this.closed) return;
      this.watchDirectory(current);
      if (!this.watches.has(current)) continue;
      let entries;
      try {
        entries = await readdir(current, { withFileTypes: true });
      } catch (error) {
        noteSuppressedError("fs-watcher-walk.readdir", error, "probe");
        continue;
      }
      for (const entry of entries) {
        const absolute = path.join(current, entry.name);
        if (this.context.noise.isNoise(absolute)) continue;
        if (entry.isDirectory()) {
          if (announce) this.context.emit({ event: "addDir", path: this.relative(absolute) });
          queue.push(absolute);
        } else if (announce && entry.isFile()) {
          this.context.emit({ event: "add", path: this.relative(absolute) });
        }
      }
    }
  }

  private watchDirectory(dir: string): void {
    if (this.closed || this.watches.has(dir)) return;
    if (this.watches.size >= this.budget) {
      this.context.fail(new WatchBudgetError(this.budget));
      return;
    }
    try {
      const handle = this.context.watch(dir, {}, (eventType, filename) =>
        this.onRaw(dir, eventType, filename)
      );
      handle.on("error", this.context.fail);
      this.watches.set(dir, handle);
    } catch (error) {
      // A directory removed between listing and watching is a race, not a failure.
      if (isMissingPathError(error)) {
        noteSuppressedError("fs-watcher-walk.watch-vanished", error, "probe");
        return;
      }
      this.context.fail(error);
    }
  }

  private onRaw(dir: string, eventType: string, filename: string | null): void {
    if (this.closed || !filename) return;
    const absolute = path.join(dir, filename);
    if (this.context.noise.isNoise(absolute)) return;
    if (filename === GITIGNORE_FILE_NAME) void this.reloadNoise();
    const known = this.watches.has(absolute);
    const kind = statKind(absolute);
    const event = mapRawEvent(eventType, kind, known);
    if (!event) return;
    if (known && kind === "directory") return;
    if (known && kind === null) this.dropTree(absolute);
    this.context.emit({ event, path: this.relative(absolute) });
    if (event === "addDir") void this.addTree(absolute, true);
  }

  /** Directories a `.gitignore` edit stopped ignoring get their watches. */
  private async reloadNoise(): Promise<void> {
    await this.context.noise.reload();
    await this.addTree(this.context.root, false);
  }

  private dropTree(dir: string): void {
    for (const [watched, handle] of this.watches) {
      if (watched !== dir && !watched.startsWith(dir + path.sep)) continue;
      this.closeHandle(handle);
      this.watches.delete(watched);
    }
  }

  private relative(absolute: string): string {
    return path.relative(this.context.root, absolute);
  }
}

export function startWalkBackend(budget: number): WatchBackend {
  return (context): WatchBackendHandle => {
    const walker = new DirectoryWalker(context, budget);
    const ready = walker.start().catch((error: unknown) => context.fail(error));
    return { ready, close: () => walker.close() };
  };
}

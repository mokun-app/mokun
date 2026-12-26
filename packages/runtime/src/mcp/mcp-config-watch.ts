// ── External edits of MCP config files ────────────────────────────────────
// A hand edit (or another tool) of `mcp.json` / `.mokun/mcp.json` / `.mokun/mcp.d` / a repo's `.mcp.json`
// reaches the running stacks through the same reload as a GUI edit. The watch
// sits on the containing directory (an editor's atomic replace swaps the
// file's inode), and a path that does not exist yet is followed from its
// nearest existing ancestor until it appears.
import fs from "node:fs";
import path from "node:path";

import { FOREIGN_MCP_CONFIG_FILES } from "./foreign-repo-config.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/**
 * Quiet time after the last file event before the config is re-read: one save
 * is several events (truncate, write, rename), and an editor's burst is one edit.
 * @provenance design
 */
export const MCP_CONFIG_DEBOUNCE_MS = 250;

/** Every file or folder a project's MCP servers are read from: Mokun's own and other tools' repo files. */
export function projectMcpConfigPaths(root: string): string[] {
  return [
    path.join(root, ".mokun", "mcp.json"),
    path.join(root, ".mokun", "mcp.d"),
    ...FOREIGN_MCP_CONFIG_FILES.map((rel) => path.join(root, ...rel.split("/")))
  ];
}

/**
 * Change stamp of the project MCP config. The workspace watcher skips `.mokun`,
 * so a repo edit of it would otherwise wait for an unrelated reload.
 */
export function projectMcpConfigStamp(root: string): string {
  return projectMcpConfigPaths(root)
    .map((file) => {
      const stat = fs.statSync(file, { throwIfNoEntry: false });
      return stat ? `${stat.mtimeMs}:${stat.size}` : "-";
    })
    .join("|");
}

/** What to watch for `target`: itself when it is a directory, else the nearest existing ancestor, filtered to the child on the way to it. */
function watchPlan(target: string): { dir: string; only?: string } {
  if (fs.statSync(target, { throwIfNoEntry: false })?.isDirectory()) return { dir: target };
  let child = target;
  let dir = path.dirname(child);
  while (!fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory() && dir !== path.dirname(dir)) {
    child = dir;
    dir = path.dirname(dir);
  }
  return { dir, only: path.basename(child) };
}

/**
 * macOS (FSEvents) may fold a burst of nested changes into one event named by
 * the deepest path (`.mokun/mcp.d/extra.json` for a watch filtered to `.mokun`).
 */
function isAtOrBelow(name: string, child: string): boolean {
  return name === child || name.startsWith(`${child}/`) || name.startsWith(`${child}${path.sep}`);
}

/**
 * Calls `onChange` once per burst of changes at or below any of `targets`
 * (files or directories, existing or not). `close` ends it for good.
 */
export function watchMcpConfig(
  targets: string[],
  onChange: () => void,
  debounceMs: number = MCP_CONFIG_DEBOUNCE_MS
): { close: () => void } {
  const watchers = new Map<string, fs.FSWatcher>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;

  const fire = (): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      const moved = arm();
      onChange();
      // A folder that just appeared is watched from now on: what landed in it before is read once more.
      if (moved) fire();
    }, debounceMs);
    timer.unref?.();
  };

  // Re-derived on every burst: the plan of a target changes when it appears or is replaced.
  // Returns whether it changed.
  const arm = (): boolean => {
    if (closed) return false;
    const before = [...watchers.keys()].join("\n");
    for (const watcher of watchers.values()) watcher.close();
    watchers.clear();
    for (const target of targets) {
      try {
        const { dir, only } = watchPlan(target);
        const key = `${dir}\0${only ?? ""}`;
        if (watchers.has(key)) continue;
        const watcher = fs.watch(dir, (_event, name) => {
          if (only === undefined || name === null || isAtOrBelow(String(name), only)) fire();
        });
        watcher.on("error", (error) => {
          noteSuppressedError("mcp-config-watch", error, "best-effort");
          fire();
        });
        watcher.unref();
        watchers.set(key, watcher);
      } catch (error) {
        noteSuppressedError("mcp-config-watch", error, "best-effort");
      }
    }
    return [...watchers.keys()].join("\n") !== before;
  };

  arm();
  // A watch delivers only once its stream runs: an edit between the caller's first read and
  // that moment is caught by one read after the quiet time (a no-op when nothing changed).
  fire();
  return {
    close: () => {
      closed = true;
      if (timer) clearTimeout(timer);
      timer = null;
      for (const watcher of watchers.values()) watcher.close();
      watchers.clear();
    }
  };
}

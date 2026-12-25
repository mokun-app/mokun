// ── Folder scan ─────────────────────────────────────────────────────────────
// What a folder trigger reads from disk: the signature of one file and, after
// a burst the watcher could not itemise, the matching files of the folder.
import { readdirSync, statSync } from "node:fs";
import path from "node:path";

import { expandHome } from "../../tools/workspace/workspace-path-resolve.js";
import { folderPathProblem } from "./folder-scope.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

import type { FileSignature } from "./agent-run-ledger-bookkeeping.js";

/** @provenance cap Directory entries one rescan reads; a larger folder is covered up to here. */
export const MAX_RESCAN_ENTRIES = 5000;

/** Size and mtime of a regular file; undefined when it is gone or not a file. */
export function fileSignature(file: string): FileSignature | undefined {
  try {
    const stat = statSync(file);
    return stat.isFile() ? { size: stat.size, mtimeMs: stat.mtimeMs } : undefined;
  } catch (error) {
    noteSuppressedError("agent-folder-scan.stat", error, "probe");
    return undefined;
  }
}

/**
 * Folder-relative POSIX paths of the files `matches` takes. Hidden entries are
 * skipped before descending; only a recursive trigger enters subfolders.
 */
export function scanFolder(
  folder: string,
  matches: (relativePath: string) => boolean,
  recursive: boolean,
  limit: number = MAX_RESCAN_ENTRIES
): string[] {
  const found: string[] = [];
  let seen = 0;
  const walk = (dir: string, prefix: string): void => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      noteSuppressedError("agent-folder-scan.readdir", error, "probe");
      return;
    }
    for (const entry of entries) {
      if (seen >= limit) return;
      if (entry.name.startsWith(".")) continue;
      seen += 1;
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (recursive) walk(path.join(dir, entry.name), relative);
      } else if (entry.isFile() && matches(relative)) {
        found.push(relative);
      }
    }
  };
  walk(folder, "");
  return found.sort();
}

/** Absolute folders of the triggers whose path is allowed (`~` expanded). */
export function allowedFolderPaths(
  triggers: ReadonlyArray<{ kind: string; path?: string }> | undefined
): string[] {
  return (triggers ?? []).flatMap((t) =>
    t.kind === "folder" && t.path && !folderPathProblem(t.path)
      ? [path.resolve(expandHome(t.path))]
      : []
  );
}

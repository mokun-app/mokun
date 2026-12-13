/**
 * Per-root explorer expansion memory (VS Code keeps the open folders of each
 * workspace). A per-viewer convenience only: every storage access is guarded,
 * and the explorer works unchanged when storage is unavailable.
 */

import {
  defaultStorage,
  readJson,
  writeJson,
  type StorageLike
} from "../../application/storage.js";

const KEY_PREFIX = "mokun.explorer.expanded:";
/** Bound the stored list so a pathological session cannot bloat storage. */
const MAX_STORED = 400;

/** The two trees the explorer shows: the code/chat workspace and a chat's working folder. */
export type ExplorerRootKind = "workspace" | "working-folder";

/**
 * The key an expansion set is stored under. A working folder is its own scope,
 * so a path that is both a code workspace and a chat's folder keeps two sets.
 */
export function expansionScope(root: string, kind: ExplorerRootKind): string {
  return kind === "workspace" ? root : `working-folder:${root}`;
}

export function loadExpandedFolders(
  workspaceRoot: string,
  storage: StorageLike | null = defaultStorage()
): Set<string> {
  try {
    const stored = readJson<unknown>(storage, KEY_PREFIX + workspaceRoot);
    if (!Array.isArray(stored)) return new Set();
    return new Set(
      stored.filter((entry): entry is string => typeof entry === "string").slice(0, MAX_STORED)
    );
  } catch {
    return new Set();
  }
}

export function saveExpandedFolders(
  workspaceRoot: string,
  expanded: ReadonlySet<string>,
  storage: StorageLike | null = defaultStorage()
): void {
  try {
    writeJson(storage, KEY_PREFIX + workspaceRoot, [...expanded].sort().slice(0, MAX_STORED));
  } catch {
    // Quota / privacy mode: expansion simply is not remembered this time.
    return;
  }
}

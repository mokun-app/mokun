/**
 * The chat's working folder as the explorer's second root: the runtime's
 * `workingFolderStatus` answer decoded, and what the explorer shows from it —
 * a mark per file this chat created or changed, roll-up dots on the folders
 * above them, and the path that just appeared. Pure; the runtime owns which
 * files changed (read back from its checkpoints) and what the chat may do.
 */

import { isRecord } from "./is-record.js";
import { ancestorsOf } from "./workspace-path.js";
import { trimTrailing } from "./char-trim.js";

export type FolderChangeKind = "created" | "modified" | "deleted";

export interface FolderChange {
  /** Folder-relative, POSIX. */
  path: string;
  change: FolderChangeKind;
  /** `revertCheckpointFile` takes `runId` + `undoPath`, never the folder-relative path. */
  runId: string;
  undoPath: string;
}

export interface WorkingFolderStatus {
  /** Absolute path of the folder. */
  root: string;
  /** `read` lists and reads; only `write` lets the explorer change files. */
  access: "read" | "write";
  changes: FolderChange[];
  /** More files changed than `changes` carries. */
  truncated: boolean;
}

/** What a changed file shows: created → "new", modified → "changed". */
export type FolderMark = "new" | "changed";

const CHANGE_KINDS: ReadonlySet<string> = new Set(["created", "modified", "deleted"]);

function readChange(value: unknown): FolderChange | null {
  if (!isRecord(value)) return null;
  const { path, change, runId, undoPath } = value;
  if (typeof path !== "string" || path.length === 0) return null;
  if (typeof change !== "string" || !CHANGE_KINDS.has(change)) return null;
  if (typeof runId !== "string" || typeof undoPath !== "string") return null;
  return { path, change: change as FolderChangeKind, runId, undoPath };
}

/** A decoded `workingFolderStatus` answer; null = no folder attached (or an unusable answer). */
export function readWorkingFolderStatus(result: unknown): WorkingFolderStatus | null {
  if (!isRecord(result) || result.success !== true) return null;
  if (typeof result.root !== "string" || result.root.length === 0) return null;
  return {
    root: result.root,
    access: result.access === "write" ? "write" : "read",
    changes: Array.isArray(result.changes)
      ? result.changes.flatMap((entry) => readChange(entry) ?? [])
      : [],
    truncated: result.truncated === true
  };
}

/** Marks by folder-relative path. A deleted file has no row left to mark. */
export function folderMarks(changes: readonly FolderChange[]): Map<string, FolderMark> {
  const marks = new Map<string, FolderMark>();
  for (const { path, change } of changes) {
    if (change !== "deleted") marks.set(path, change === "created" ? "new" : "changed");
  }
  return marks;
}

/** Folders with a changed file still on disk anywhere below — the roll-up dot. */
export function folderChangedDirs(changes: readonly FolderChange[]): Set<string> {
  const dirs = new Set<string>();
  for (const { path, change } of changes) {
    if (change !== "deleted") for (const dir of ancestorsOf(path)) dirs.add(dir);
  }
  return dirs;
}

/**
 * The path newly in `next` that a row can show, or null. No `previous` (the
 * first answer for this folder) and an unchanged set both yield null: only a
 * change that happens while the tab is open pulls the tree to it.
 */
export function freshChangePath(
  previous: readonly FolderChange[] | null,
  next: readonly FolderChange[]
): string | null {
  if (previous === null) return null;
  const known = new Set(previous.map((change) => change.path));
  const fresh = next.filter((change) => change.change !== "deleted" && !known.has(change.path));
  return fresh.at(-1)?.path ?? null;
}

/** Last segment of the folder's path (either separator), or the path itself. */
export function folderDisplayName(root: string): string {
  const trimmed = trimTrailing(root, "\\/");
  return trimmed.split(/[\\/]/).pop() || trimmed || root;
}

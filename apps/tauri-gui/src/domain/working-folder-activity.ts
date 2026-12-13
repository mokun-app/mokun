/**
 * The file Mokun reads or writes right now, on the Folder tab. A running
 * live-turn step carries `resolvedPath` — the absolute file it touches, named
 * by the runtime — and the tab pulses that file's row. Two pure stages: the
 * absolute targets of the running steps (one selector over the live turn),
 * then those targets inside one folder, as the tree's folder-relative paths.
 */

import { isRecord } from "./is-record.js";
import { readTurnStep } from "./presentation-step.js";
import { ancestorsOf, relativeUnder } from "./workspace-path.js";

/** What the step does to its file; the tooltip's verb. */
export type LiveFileAction = "read" | "write";

export interface LiveFileTarget {
  /** Absolute path, as the runtime resolved it. */
  path: string;
  action: LiveFileAction;
}

/** What a tree row shows: the file itself, or a folder holding it. */
export type LiveRowMark = LiveFileAction | "below";

export interface FolderActivity {
  /** Folder-relative file path → action. */
  files: ReadonlyMap<string, LiveFileAction>;
  /** Folders (folder-relative) with a live file somewhere below. */
  dirs: ReadonlySet<string>;
}

export const NO_LIVE_TARGETS: readonly LiveFileTarget[] = [];

export const NO_FOLDER_ACTIVITY: FolderActivity = { files: new Map(), dirs: new Set() };

/**
 * The files the running steps of `liveTurn` name. The runtime's
 * `resolvedAccess` says read or write (absent: read), so no tool name is
 * parsed; a write wins when two running steps name the same file.
 */
export function liveFileTargets(
  liveTurn: { steps: ReadonlyArray<unknown> } | null | undefined
): readonly LiveFileTarget[] {
  const byPath = new Map<string, LiveFileAction>();
  for (const raw of liveTurn?.steps ?? []) {
    if (!isRecord(raw) || raw.phase !== "running") continue;
    if (typeof raw.resolvedPath !== "string" || raw.resolvedPath.length === 0) continue;
    const step = readTurnStep(raw);
    if (!step?.resolvedPath) continue;
    const action: LiveFileAction = step.resolvedAccess === "write" ? "write" : "read";
    if (byPath.get(step.resolvedPath) !== "write") byPath.set(step.resolvedPath, action);
  }
  if (byPath.size === 0) return NO_LIVE_TARGETS;
  return [...byPath].map(([path, action]) => ({ path, action }));
}

export function sameLiveFileTargets(
  a: readonly LiveFileTarget[],
  b: readonly LiveFileTarget[]
): boolean {
  return (
    a === b ||
    (a.length === b.length &&
      a.every((entry, index) => entry.path === b[index]?.path && entry.action === b[index]?.action))
  );
}

/** The targets inside `root`, keyed the way the tree's rows are. */
export function folderActivity(targets: readonly LiveFileTarget[], root: string): FolderActivity {
  if (targets.length === 0) return NO_FOLDER_ACTIVITY;
  const files = new Map<string, LiveFileAction>();
  const dirs = new Set<string>();
  for (const target of targets) {
    const path = relativeUnder(root, target.path);
    if (path === null) continue;
    files.set(path, target.action);
    for (const dir of ancestorsOf(path)) dirs.add(dir);
  }
  return files.size === 0 ? NO_FOLDER_ACTIVITY : { files, dirs };
}

/** The mark a row shows; a file wins over the folder roll-up. */
export function liveRowMark(
  activity: FolderActivity,
  path: string,
  isDirectory: boolean
): LiveRowMark | null {
  if (isDirectory) return activity.dirs.has(path) ? "below" : null;
  return activity.files.get(path) ?? null;
}

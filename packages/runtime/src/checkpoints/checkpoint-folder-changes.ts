/**
 * What this conversation changed inside one folder — the chat working folder
 * is an extra write root, so the checkpoint plane already holds every change
 * under it as an absolute entry path; this reads those entries back as a
 * change list instead of keeping a second ledger.
 *
 * A path's story spans runs: the OLDEST run that touched it says whether it
 * existed before the conversation did (created vs modified); the disk says
 * whether it is still there (deleted). A file created and removed again within
 * the conversation changed nothing and is left out.
 */

import path from "node:path";

import { canonicalizeFsPath, relativeInside } from "../tools/workspace-write/path-identity.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { lstatOrNull, type RunFileRow } from "./checkpoint-entry.js";
import { rootIdentity } from "./checkpoint-paths.js";

/**
 * Rows returned for one folder; a conversation that touched more says so
 * through `truncated`.
 * @provenance cap
 */
export const MAX_FOLDER_CHANGES = 1_000;

export interface FolderRunSource {
  /** This conversation's runs, newest first. */
  listRuns(): Array<{ runId: string }>;
  listRunFiles(runId: string): RunFileRow[];
}

export interface FolderChange {
  /** Folder-relative POSIX path. */
  path: string;
  change: "created" | "modified" | "deleted";
  /** Newest run that holds the path — with `undoPath`, the `revertCheckpointFile` target. */
  runId: string;
  /** The path as the checkpoint plane spells it (absolute, canonical). */
  undoPath: string;
}

export interface FolderChanges {
  changes: FolderChange[];
  truncated: boolean;
}

/** The checkpoint entry path of `absPath` under `folder`, or null when it lies outside. */
export function folderEntryPath(folder: string, absPath: string): string | null {
  const identity = rootIdentity(folder);
  const rel = relativeInside(identity, canonicalizeFsPath(absPath));
  return rel === null ? null : path.join(identity.path, rel);
}

function presentOnDisk(absPath: string): "file" | "directory" | "absent" {
  try {
    const stat = lstatOrNull(absPath);
    if (!stat) return "absent";
    return stat.isDirectory() ? "directory" : "file";
  } catch (error) {
    noteSuppressedError("checkpoint-folder-changes.presentOnDisk", error, "probe");
    return "file";
  }
}

export function changesWithinFolder(source: FolderRunSource, folder: string): FolderChanges {
  const identity = rootIdentity(folder);
  const touched = new Map<
    string,
    { entryPath: string; rel: string; runId: string; existed: boolean }
  >();
  for (const { runId } of source.listRuns()) {
    for (const row of source.listRunFiles(runId)) {
      if (!path.isAbsolute(row.relPath)) continue;
      const rel = relativeInside(identity, canonicalizeFsPath(row.relPath));
      if (!rel) continue;
      const known = touched.get(rel);
      // Newest first: the first sight names the run, the last one the pre-conversation state.
      touched.set(rel, {
        entryPath: row.relPath,
        rel,
        runId: known?.runId ?? runId,
        existed: row.existed
      });
    }
  }
  const changes: FolderChange[] = [];
  for (const entry of touched.values()) {
    const state = presentOnDisk(path.join(identity.path, entry.rel));
    if (state === "directory") continue;
    if (state === "absent" && !entry.existed) continue;
    changes.push({
      path: entry.rel.split(path.sep).join("/"),
      change: state === "absent" ? "deleted" : entry.existed ? "modified" : "created",
      runId: entry.runId,
      undoPath: entry.entryPath
    });
  }
  changes.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return {
    changes: changes.slice(0, MAX_FOLDER_CHANGES),
    truncated: changes.length > MAX_FOLDER_CHANGES
  };
}

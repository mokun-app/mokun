/**
 * Write a checkpoint run's pre-images into ANOTHER tree.
 *
 * The Done checks need the project as it stood before this submit to tell the
 * failures this run caused from the ones the project already had. That tree is
 * a mirror of the current state (a git worktree) with every path this run
 * changed put back from the run's pre-images — the same restore plane as
 * /rewind, aimed at the mirror and copying (never moving) the snapshots so the
 * real checkpoint stays undoable. Paths outside the workspace (extra write
 * roots) have no place in the mirror and are skipped.
 */

import path from "node:path";

import type { CheckpointFileEntry } from "./checkpoint-entry.js";
import { restoreEntriesInOrder, type RestoreSpace } from "./checkpoint-restore.js";

export interface MaterializeResult {
  restored: number;
  /** Paths that could not be put back, with the reason. */
  skipped: string[];
}

function insideTarget(targetRoot: string, entryPath: string): string {
  if (path.isAbsolute(entryPath)) throw new Error("outside the workspace");
  const abs = path.resolve(targetRoot, entryPath);
  const rel = path.relative(targetRoot, abs);
  if (rel.startsWith("..") || path.isAbsolute(rel)) throw new Error("escapes the target tree");
  return abs;
}

export function materializePreImages(
  run: { runDir: string; files: readonly CheckpointFileEntry[] },
  targetRoot: string
): MaterializeResult {
  const root = path.resolve(targetRoot);
  const skipped: string[] = [];
  const selected = run.files.filter((entry) => {
    const outside =
      path.isAbsolute(entry.relPath) ||
      (entry.movedTo !== undefined && path.isAbsolute(entry.movedTo));
    if (outside) skipped.push(`${entry.relPath}: outside the workspace`);
    return !outside;
  });
  const space: RestoreSpace = {
    runDir: run.runDir,
    toAbs: (entryPath) => insideTarget(root, entryPath),
    rootOf: () => root,
    keyOf: (entryPath) => path.normalize(entryPath)
  };
  const { outcomes, failures } = restoreEntriesInOrder(space, selected, {
    preserveSnapshots: true
  });
  for (const failure of failures) skipped.push(`${failure.entry.relPath}: ${failure.message}`);
  return { restored: outcomes.size, skipped };
}

/**
 * One file's change history for an undo / redo gesture, read back from the
 * runs that touched it (the agent's and the user's alike, oldest to newest).
 * An `undo` run (a user write that put the earlier state back) takes the
 * newest change off the stack and its pre-image — the file as that change
 * left it — is what a `redo` writes; any other run is a change and ends what
 * could be redone. A run that created the file or kept no copied pre-image
 * cannot be walked back, so history starts after it.
 */

import { fingerprintMatches } from "./checkpoint-fingerprint.js";
import type { Fingerprint } from "./checkpoint-entry.js";
import { versionBeforeRun, type PreviousVersionHost } from "./checkpoint-previous-version.js";
import type { UserChangeKind } from "./checkpoint-types.js";

export interface FileChange {
  runId: string;
  label: string;
  startedAt: number;
  /** The user's own change; false: a run of the agent. */
  user: boolean;
  change?: UserChangeKind;
  /** The file as it was before this change. */
  snapshotPath: string;
}

/**
 * Who a run is the work of. A `quick` edit is written through the user-write
 * path but is Mokun's: the user's sentence, the model's change.
 */
export function runAuthor(run: { user?: boolean; change?: UserChangeKind }): "user" | "mokun" {
  return run.user === true && run.change !== "quick" ? "user" : "mokun";
}

export interface FileRedoStep {
  change: FileChange;
  /** The file as the undone change left it. */
  snapshotPath: string;
}

export interface FileHistory {
  /** Changes that can still be taken back, newest first. */
  undo: FileChange[];
  /** Undone changes that can be re-applied, the one undone last first. */
  redo: FileRedoStep[];
  /** The file still holds what the newest run left; false: something else wrote it since. */
  intact: boolean;
}

export function readFileHistory(host: PreviousVersionHost, filePath: string): FileHistory {
  const done: FileChange[] = [];
  let undone: FileRedoStep[] = [];
  let left: Fingerprint | undefined;
  for (const run of host.listRuns().slice().reverse()) {
    const version = versionBeforeRun(host, run.runId, filePath);
    if (version === undefined) continue;
    left = version?.postWrite;
    if (version === null || !version.existed || !version.snapshotPath) {
      done.length = 0;
      undone = [];
      continue;
    }
    const { snapshotPath } = version;
    if (version.change === "undo") {
      const taken = done.pop();
      if (taken) undone.push({ change: taken, snapshotPath });
    } else if (version.change === "redo") {
      const again = undone.pop();
      if (again) done.push(again.change);
    } else {
      done.push({
        runId: version.runId,
        label: version.label,
        startedAt: version.startedAt,
        user: version.user === true,
        ...(version.change ? { change: version.change } : {}),
        snapshotPath
      });
      undone = [];
    }
  }
  return {
    undo: done.reverse(),
    redo: undone.reverse(),
    intact: left !== undefined && fingerprintMatches(left, filePath)
  };
}

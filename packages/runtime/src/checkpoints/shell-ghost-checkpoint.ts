/**
 * Shell command ↔ checkpoint run: take the ghost snapshot before a command,
 * and when it settles record what it changed into the CURRENT checkpoint run
 * (Files Changed + Undo / rewind) and summarize it in one short line.
 *
 * The run is flagged as shell-active (rewind warns about a partial restore)
 * only when the command's changes are NOT fully undoable: no snapshot, a
 * change over the budget, or nothing to record into.
 */

import { rmSync } from "node:fs";

import { logRuntimeEvent } from "../utils/runtime-log.js";
import {
  formatShellCheckpointNote,
  formatShellCheckpointUnavailable
} from "./checkpoint-shell-record.js";
import type { ShellObservedChange, ShellRecordResult } from "./checkpoint-types.js";
import {
  captureShellGhost,
  observeShellGhost,
  type ShellGhost,
  type ShellGhostBudget
} from "./shell-ghost-snapshot.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

/** The checkpoint side a shell command records into (CheckpointManager or a double). */
export interface ShellCheckpointSink {
  recordShellChanges?(changes: readonly ShellObservedChange[]): ShellRecordResult;
  markShellActivity?(): void;
  /** True when a tool write of this session left the path as it is now. */
  isToolAuthored?(absPath: string): boolean;
}

export interface ShellGhostSettlement {
  /** Workspace-absolute paths the command created/modified, and deleted. */
  touched: string[];
  deleted: string[];
  /** Those git only brought along from commits older than the command, in neither list above. */
  broughtByGit: string[];
  /** One short model-facing line (undefined when nothing changed). */
  note?: string;
}

export type ShellGhostCapture = { ok: true; ghost: ShellGhost } | { ok: false; reason: string };

export async function beginShellGhost(
  workspaceRoot: string,
  budget?: ShellGhostBudget
): Promise<ShellGhostCapture> {
  const started = performance.now();
  logRuntimeEvent("checkpoint", "shell snapshot start");
  try {
    const ghost = await captureShellGhost(workspaceRoot, budget);
    logRuntimeEvent("checkpoint", "shell snapshot done", {
      ms: Math.round(performance.now() - started)
    });
    return { ok: true, ghost };
  } catch (error) {
    console.warn("[checkpoint] shell snapshot failed:", error);
    return { ok: false, reason: unknownErrorMessage(error, "snapshot failed") };
  }
}

/** Observe, record, summarize. Never throws — a failure is reported as not undoable. */
export async function settleShellGhost(
  ghost: ShellGhost,
  sink: ShellCheckpointSink | undefined,
  wroteByOtherSession?: (absPath: string) => boolean
): Promise<ShellGhostSettlement> {
  let stageDir: string | undefined;
  const started = performance.now();
  try {
    const observed = await observeShellGhost(ghost);
    logRuntimeEvent("checkpoint", "shell observe done", {
      ms: Math.round(performance.now() - started),
      changed: observed.changes.length
    });
    stageDir = observed.stageDir;
    // A snapshot diff spans the command's lifetime: what a tool of this or another session
    // wrote meanwhile is not the shell's.
    const changes = observed.changes.filter(
      (c) => !sink?.isToolAuthored?.(c.absPath) && !wroteByOtherSession?.(c.absPath)
    );
    const pathsOf = (kept: (change: ShellObservedChange) => boolean): string[] =>
      changes.filter(kept).map((c) => c.absPath);
    const paths = {
      touched: pathsOf((c) => !c.broughtByGit && c.change !== "deleted"),
      deleted: pathsOf((c) => !c.broughtByGit && c.change === "deleted"),
      broughtByGit: pathsOf((c) => c.broughtByGit === true)
    };
    if (!sink?.recordShellChanges) {
      if (changes.length > 0) sink?.markShellActivity?.();
      return paths;
    }
    const recorded = sink.recordShellChanges(changes);
    if (recorded.undoable < recorded.changed || observed.omitted > 0) sink.markShellActivity?.();
    const note = formatShellCheckpointNote(recorded, { omitted: observed.omitted });
    return { ...paths, ...(note ? { note } : {}) };
  } catch (error) {
    console.warn("[checkpoint] shell change observation failed:", error);
    sink?.markShellActivity?.();
    const reason = unknownErrorMessage(error, "observation failed");
    return {
      touched: [],
      deleted: [],
      broughtByGit: [],
      note: formatShellCheckpointUnavailable(reason)
    };
  } finally {
    if (stageDir) rmSync(stageDir, { recursive: true, force: true });
  }
}

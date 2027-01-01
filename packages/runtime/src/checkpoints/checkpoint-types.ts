/**
 * Public shapes of the checkpoint plane (results, coverage verdicts, options)
 * and the persisted run manifest.
 */

import type { CheckpointFileEntry, Fingerprint } from "./checkpoint-entry.js";

export interface CheckpointManifest {
  runId: string;
  label: string;
  startedAt: number;
  /**
   * The conversation whose submit opened this run. Undo / rewind of one chat
   * only ever walks its own runs; runs written before sessions were stamped
   * carry none and stay visible to every chat (the old shared behaviour).
   */
  sessionId?: string;
  files: CheckpointFileEntry[];
  /** Files undone one by one that a redo can put back (`checkpoint-file-redo.ts`). */
  undone?: UndoneFile[];
  /** Files whose change the user discarded; what later writes leave there does not bring it back. */
  discarded?: DiscardedFile[];
  /** Set while a rewind of the run can be put back (`checkpoint-rewind-undo.ts`). */
  rewound?: RewoundRun;
  /** True when the run also executed shell commands / other uncheckpointed mutations. */
  shellRan?: boolean;
  /** Extra write roots (absolute) that absolute entry paths may live under. */
  roots?: string[];
  /** The user's own change, not the agent's: undone only while its path still holds what it wrote. */
  user?: true;
  /** What a user change was (absent on runs written before it was stamped). */
  change?: UserChangeKind;
}

/** A discarded change of a run; `left` is what the run had left at the path, so its own later write ends the mark. */
export interface DiscardedFile {
  path: string;
  left: Fingerprint[];
}

/** One undone file of a run and what its redo needs. */
export interface UndoneFile {
  /** The path the undo was asked for. */
  path: string;
  /** The entries the undo consumed; a redo returns them to the run. */
  entries: CheckpointFileEntry[];
  /** The state the undo replaced; `postWrite` is what the undo left instead. */
  replaced: CheckpointFileEntry[];
}

/** A rewound run as it was, and what putting it back needs. */
export interface RewoundRun {
  files: CheckpointFileEntry[];
  /** The state the rewind replaced; `postWrite` is what the rewind left instead. */
  replaced: CheckpointFileEntry[];
  shellRan?: boolean;
}

/**
 * What a user's own change to a file was. An `undo` / `redo` run restores the
 * file's earlier state and is read back as a step of the file's history
 * (`checkpoint-file-history.ts`), not as a change of its own. A `quick` edit is
 * the model's small change to a selection, written through the user-write path
 * while no turn runs (`design/design-quick-edit.ts`): history lists it as a run
 * of the model.
 */
export type UserChangeKind = "edit" | "tweak" | "restore" | "undo" | "redo" | "quick";

/** How a user's own change (not the agent's) joins the checkpoint plane. */
export interface UserWriteIntent {
  label: string;
  /** Consecutive changes with the same key share one run (default: each change is its own). */
  coalesceKey?: string;
  /** The conversation's agent run is active: the change gets a run beside it. */
  duringRun: boolean;
  /** The text the change writes to the file; with it, undoing the change refuses once a later write replaced it. */
  writes?: string;
  /** What the change is; stamped on the run that records it. */
  change?: UserChangeKind;
}

export interface CheckpointRunInfo {
  runId: string;
  label: string;
  startedAt: number;
  sessionId?: string;
  fileCount: number;
  /** The user's own change, not the agent's. */
  user?: true;
}

export interface RewindResult {
  runId: string;
  label: string;
  restored: string[];
  deleted: string[];
  /** Paths that could not be restored, each with its reason. */
  errors: string[];
  /** Paths left as they are because a newer change of the user's holds them: not a failure. */
  kept: string[];
  /** The run also ran shell commands whose file changes were not undone. */
  shellRan: boolean;
  /**
   * Some restorable entries failed: the run is kept with them and a rewind
   * stops here. Held entries are kept too, without this flag.
   */
  incomplete?: boolean;
  /** The replaced state is stored: the rewind of this run can be put back. */
  undoable: boolean;
}

export interface RevertFileResult {
  runId: string;
  relPath: string;
  /** "restored" = pre-image written back, "deleted" = file the run created. */
  outcome: "restored" | "deleted";
  /** Every path the undo touched (a move is undone as a unit). */
  paths: string[];
  /** Files from the same run still holding agent changes. */
  remainingFiles: number;
  /** The undone change is stored and can be put back. */
  redoable: boolean;
}

export interface RevertTransactionResult {
  success: boolean;
  runId: string;
  restored: string[];
  deleted: string[];
  writtenPaths: string[];
  conflicts: string[];
  remainingFiles: number;
  attemptsRemaining: number;
  cause: string;
  error?: string;
}

/**
 * What a checkpoint call actually secured.
 *  - `captured` — the pre-image (or the path's absence) is restorable.
 *  - `untracked` — outside the checkpoint domain; nothing recorded or claimed.
 *  - `failed` — the pre-image could not be secured (protected path, size cap,
 *    read error); the caller must refuse a destructive change.
 */
export interface CheckpointCoverage {
  status: "captured" | "untracked" | "failed";
  path: string;
  reason?: string;
}

export interface RecordBeforeWriteOptions {
  /**
   * Record nothing when the pre-image cannot be captured, so the caller can
   * refuse the write (fail closed). Without it the path is still listed as
   * unrestorable, which keeps rewind honest for writers that proceed anyway.
   */
  requireRestorable?: boolean;
  /** Extra write roots (session working folder) whose paths are tracked too. */
  writeRoots?: readonly string[];
  /** Tags the entries for `settleCall` (prune what the call never changed). */
  callId?: string;
}

/** Outcome of a checkpointed delete/move: whether the manager already performed it. */
export interface CheckpointedMutation {
  coverage: CheckpointCoverage;
  /** True when the manager itself performed the mutation (relocation). */
  performed: boolean;
}

/** One file a settled shell command changed (shell ghost snapshot observation). */
export interface ShellObservedChange {
  /** Absolute path of the changed file. */
  absPath: string;
  change: "created" | "modified" | "deleted";
  /** Staged pre-image (absolute) — adopted into the run, not copied. */
  preImage?: string;
  /** Why no pre-image exists for a modified / deleted file. */
  unrestorable?: string;
  /** Git brought it from a commit older than the command (`shell-ghost-arrivals.ts`). */
  broughtByGit?: true;
}

/** What recording one command's changes secured. */
export interface ShellRecordResult {
  /** Workspace paths the command changed (tracked by the checkpoint plane). */
  changed: number;
  /** Of those, restorable by Undo / rewind. */
  undoable: number;
}

/** The files of one run whose change is no longer on disk (`CheckpointRunReview.undoneFiles`). */
export interface UndoneRunFiles {
  paths: string[];
  discarded: string[];
}

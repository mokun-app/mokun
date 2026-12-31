/**
 * Checkpoint / rewind — shadow pre-images of everything the agent touches, so
 * any run can be undone (GUI "Restore checkpoint") without relying on git.
 *
 * Design:
 *  - One checkpoint per user submit ("run"). Each entry restores the state its
 *    path had when it was recorded; restores unwind the entries as a stack
 *    (see `checkpoint-entry.ts`).
 *  - Content writes COPY the pre-image (first write per path wins). Deletes
 *    and moves never copy: the object is RELOCATED into the run's trash or
 *    recorded as a move, O(1) at any size, and renamed back on restore.
 *  - Paths are classified by canonical identity (`checkpoint-paths.ts`), the
 *    same identity sandbox validation uses.
 *  - Storage: .mokun/checkpoints/<runId>/ with a manifest, snapshots, trash.
 *    Retention keeps the newest MAX_RUNS per conversation (store-wide cap 8×,
 *    which spares runs another conversation changed within the last hour).
 */

import path from "node:path";

import { CheckpointActiveRun } from "./checkpoint-active-run.js";
import type { CheckpointFileEntry, RunFileRow } from "./checkpoint-entry.js";
import { CheckpointRunReview } from "./checkpoint-run-review.js";
import { FirstWriteAnnouncer } from "./checkpoint-first-write.js";
import { materializePreImages, type MaterializeResult } from "./checkpoint-materialize.js";
import { revertActiveRun, type ModelRevertRequest } from "./checkpoint-model-revert.js";
import { CheckpointPathSpace } from "./checkpoint-paths.js";
import { fingerprintPostWrite } from "./checkpoint-record.js";
import { checkpointStoreOf, type CheckpointRunStore } from "./checkpoint-run-store.js";
import {
  dropUnchangedCallEntries,
  moveSubjectInto,
  relocationHostFor,
  removeSubjectInto,
  snapshotSubject,
  userChangeHostFor,
  type SubjectChangeHost
} from "./checkpoint-subject-changes.js";
import { supersededEntries } from "./checkpoint-user-conflicts.js";
import {
  UserRunBook,
  userChangeRecorder,
  type UserChangeRecorder,
  type UserRunHost
} from "./checkpoint-user-runs.js";
import { recordShellObservedChanges } from "./checkpoint-shell-record.js";
import { ToolWriteLedger } from "./tool-write-ledger.js";
import type {
  CheckpointCoverage,
  CheckpointedMutation,
  CheckpointManifest,
  CheckpointRunInfo,
  RecordBeforeWriteOptions,
  RevertFileResult,
  RevertTransactionResult,
  RewindResult,
  ShellObservedChange,
  UserWriteIntent,
  ShellRecordResult
} from "./checkpoint-types.js";

export type {
  CheckpointCoverage,
  CheckpointedMutation,
  CheckpointRunInfo,
  RecordBeforeWriteOptions,
  RevertFileResult,
  RevertTransactionResult,
  RewindResult,
  UserWriteIntent
} from "./checkpoint-types.js";

export class CheckpointManager {
  /** The conversation this handle records for (stamped on every run it opens). */
  private sessionId: string;
  private store!: CheckpointRunStore;
  private paths!: CheckpointPathSpace;
  private readonly run = new CheckpointActiveRun();
  private readonly review = new CheckpointRunReview({
    sessionId: () => this.sessionId,
    store: () => this.store,
    paths: () => this.paths,
    run: this.run
  });
  // Re-bound only by `retarget` — the instance itself is a stable handle.
  private root!: string;
  /** Most recent write path this session (even if already snapshotted). */
  private lastWriteRelPath: string | undefined;
  private lastWriteTransactionPaths: string[] = [];
  private modelRevertAttempts = new Map<string, number>();
  private readonly userRuns = new UserRunBook();
  private readonly entryCalls = new WeakMap<CheckpointFileEntry, string>();
  private readonly firstWrite = new FirstWriteAnnouncer();
  /** What tool writes left on disk, so a shell is not credited with them. */
  private readonly toolWrites = new ToolWriteLedger(() => this.paths);

  constructor(workspaceRoot: string, sessionId = "") {
    this.sessionId = sessionId;
    this.bindRoot(workspaceRoot);
  }

  /** This conversation's runs that touched a file or carry a mutation marker, newest first. */
  listRuns(): CheckpointRunInfo[] {
    return this.review.listRuns();
  }

  /** Undo the most recent run (`CheckpointRunReview.rewindLast`). */
  rewindLast = (): RewindResult | null => this.review.rewindLast();

  /** Per-message restore: the agent's runs down to the given one, sparing `keep`. */
  rewindTo(runId: string, keep: readonly string[] = []): RewindResult[] {
    return this.review.rewindTo(runId, keep);
  }

  previewRewind = (runId: string) => this.review.previewRewind(runId);

  changedSinceRewind = () => this.review.changedSinceRewind();

  /** Put the last `rewindTo` back; possible until the next run begins. */
  undoRewind = () => this.review.undoRewind();

  /** What `rewindTo` (or `revertFile` of `relPath`) would overwrite although something else wrote it last. */
  changedSince(runId: string, relPath?: string): string[] {
    return this.review.changedSince(runId, relPath);
  }

  /** Undo ONE path from a run (`CheckpointRunReview.revertFile`). */
  revertFile(runId: string, relPath: string): RevertFileResult | { error: string } {
    return this.review.revertFile(runId, relPath);
  }

  /** Put a change `revertFile` took back again (`CheckpointRunReview.redoFile`). */
  redoFile(runId: string, relPath: string): RevertFileResult | { error: string } {
    return this.review.redoFile(runId, relPath);
  }

  /** What `redoFile` would overwrite although something wrote it after the undo. */
  changedSinceUndo(runId: string, relPath: string): string[] {
    return this.review.changedSinceUndo(runId, relPath);
  }

  /** The files of a run whose change is no longer on disk (`CheckpointRunReview.undoneFiles`). */
  undoneFiles = (runId: string) => this.review.undoneFiles(runId);
  noteDiscarded = (filePath: string) => this.review.noteDiscarded(filePath);

  // Read only, each documented at its owner (`CheckpointRunReview`).
  netChanges = (runId: string, listed: readonly string[]) => this.review.netChanges(runId, listed);
  runFileChange = (runId: string, filePath: string) => this.review.runFileChange(runId, filePath);
  previousVersion = (filePath: string) => this.review.previousVersion(filePath);
  fileVersions = (filePath: string) => this.review.fileVersions(filePath);
  fileHistory = (filePath: string) => this.review.fileHistory(filePath);

  /** Paths a run changed and can still undo, first touch order. */
  listRunFiles(runId: string): RunFileRow[] {
    return this.review.listRunFiles(runId);
  }

  /** Root whose checkpoint store (in the project's state folder) this manager records into and restores from. */
  get workspaceRoot(): string {
    return this.root;
  }

  /**
   * Re-root in place when the host switches to a session with another
   * effective workspace. The current run is closed (a session boundary is a
   * run boundary) and the next write or `beginRun` opens one under the new root. Identity is preserved on purpose: the
   * controller, tool executor and IPC all hold this instance, so a
   * replacement object would leave them recording against the old root.
   */
  retarget(workspaceRoot: string, sessionId: string = this.sessionId): void {
    this.closeCurrentRun();
    this.lastWriteRelPath = undefined;
    this.lastWriteTransactionPaths = [];
    this.userRuns.endRun();
    this.sessionId = sessionId;
    this.bindRoot(workspaceRoot);
  }

  private bindRoot(workspaceRoot: string): void {
    this.root = path.resolve(workspaceRoot);
    this.store = checkpointStoreOf(this.root);
    this.paths = new CheckpointPathSpace(this.root);
    this.run.store = this.store;
  }

  private closeCurrentRun(): void {
    const dropped = this.run.close();
    if (dropped) this.modelRevertAttempts.delete(dropped);
  }

  /** Start a new checkpoint run (called once per user submit); the last rewind stands from here on. */
  beginRun(label: string): string {
    this.review.forgetRewind();
    return this.openRun(label);
  }

  private openRun(label: string): string {
    this.closeCurrentRun();
    this.userRuns.endRun();
    return this.run.open(label, this.sessionId);
  }

  currentRunId(): string | undefined {
    return this.run.current?.runId;
  }

  /** This submit's pre-images written into `targetRoot` (Done-check baseline; copies only). */
  materializeCurrentRunPreImages(targetRoot: string): MaterializeResult {
    this.run.flush();
    const current = this.run.current;
    if (!current) return { restored: 0, skipped: [] };
    return materializePreImages(
      { runDir: this.run.runDir(current), files: current.files },
      targetRoot
    );
  }

  private ensureRun(): CheckpointManifest {
    // Writes can happen outside an explicit submit (e.g. resumed runs) —
    // auto-open a run so they are still undoable, never in a run of the user's.
    if (!this.run.current || this.run.current.user) this.beginRun("(untracked run)");
    return this.run.current!;
  }

  /** What recording a subject needs from this manager, read at the moment of the step. */
  private changeHost(): SubjectChangeHost {
    return {
      run: this.run,
      paths: this.paths,
      toolWrites: this.toolWrites,
      entryCalls: this.entryCalls,
      noteLastWrite: (relPath) => {
        this.lastWriteRelPath = relPath;
      },
      recordBeforeWrite: (filePath, options) => this.recordBeforeWrite(filePath, options)
    };
  }

  /**
   * Snapshot a write subject's pre-image before the first write of the current
   * run. Never throws — the returned coverage says what was secured.
   */
  recordBeforeWrite(filePath: string, options: RecordBeforeWriteOptions = {}): CheckpointCoverage {
    const coverage = snapshotSubject(this.changeHost(), filePath, options, () => this.ensureRun());
    this.firstWrite.announce(this.run.current?.runId);
    return coverage;
  }

  /** Listen for the first agent write of each run (not the user's own); returns the unsubscribe. */
  onFirstWriteOfRun(listener: () => void): () => void {
    return this.firstWrite.listen(listener);
  }

  /** A change of the USER's own; the run it joins is chosen by `checkpoint-user-runs.ts`. */
  userChange(intent: UserWriteIntent, options: RecordBeforeWriteOptions = {}): UserChangeRecorder {
    const host = userChangeHostFor(
      () => this.changeHost(),
      (next) => this.userRuns.select(next, this.userRunHost())
    );
    return userChangeRecorder(host, intent, options);
  }

  /** Snapshot a file before the user changes it. */
  recordUserWrite(
    filePath: string,
    intent: UserWriteIntent,
    options: RecordBeforeWriteOptions = {}
  ): CheckpointCoverage {
    return this.userChange(intent, options).record(filePath);
  }

  private userRunHost(): UserRunHost {
    return {
      current: () => this.run.current,
      beginRun: (label) => this.openRun(label),
      store: this.store,
      newManifest: (label) => this.run.newManifest(label, this.sessionId),
      prune: () => this.run.prune(),
      superseded: (manifest) =>
        supersededEntries(manifest, this.review.restoreSpace(manifest)).length > 0
    };
  }

  /**
   * Checkpointed delete: RELOCATE the subject into the run's trash (same
   * volume rename — O(1), no size cap) so restore renames it back. Across
   * volumes it falls back to a copied pre-image, and the caller removes the
   * original (`performed: false`). Untracked subjects are left to the caller.
   */
  removeSubject(filePath: string, options: RecordBeforeWriteOptions = {}): CheckpointedMutation {
    const runFor = () => this.ensureRun();
    return removeSubjectInto(this.changeHost(), filePath, options, runFor, false);
  }

  /**
   * Checkpointed move `from` → `to`, performed here and recorded as a move (no
   * copy at any size). A displaced destination is relocated into trash first.
   */
  moveSubject(
    from: string,
    to: string,
    options: RecordBeforeWriteOptions = {}
  ): CheckpointedMutation {
    const runFor = () => this.ensureRun();
    return moveSubjectInto(this.changeHost(), from, to, options, runFor, false);
  }

  /**
   * Close one tool call: drop the entries it recorded for paths it never
   * changed (the handler rejected or failed before writing) — they would
   * otherwise show in Files Changed and "restore" nothing, or delete a later
   * unrelated file at the same path.
   */
  settleCall(callId: string): void {
    const manifest = this.run.current;
    if (!manifest) return;
    const space = this.review.restoreSpace(manifest);
    const dropped = dropUnchangedCallEntries(manifest, callId, this.entryCalls, space);
    if (dropped.length === 0) return;
    this.store.removeSnapshots(manifest.runId, dropped);
    this.run.flush();
  }

  /** Capture the exact post-write state used by conflict-checked model revert. */
  recordAfterWrite(filePath: string): void {
    this.recordAfterWriteBatch([filePath]);
  }

  /** Record one tool call's complete post-write set as a single revert transaction. */
  recordAfterWriteBatch(filePaths: string[]): void {
    for (const filePath of filePaths) this.toolWrites.note(filePath);
    const manifest = this.run.current;
    if (!manifest) return;
    const recorded = fingerprintPostWrite(
      manifest,
      filePaths,
      this.paths,
      this.review.restoreSpace(manifest)
    );
    if (recorded.length > 0) {
      this.lastWriteTransactionPaths = Array.from(new Set(recorded));
      this.lastWriteRelPath = recorded[recorded.length - 1];
    }
    this.run.flush();
  }

  /**
   * Model-facing, current-submit-only revert. Validation is complete before any
   * mutation; fingerprints ensure user/external edits are never overwritten.
   */
  revertCurrentTransaction(input: ModelRevertRequest): RevertTransactionResult {
    this.run.flush();
    return revertActiveRun(
      {
        current: this.run.current,
        attempts: this.modelRevertAttempts,
        store: this.store,
        paths: this.paths,
        restoreSpace: (manifest) => this.review.restoreSpace(manifest),
        lastTransactionPaths: this.lastWriteTransactionPaths,
        lastWriteRelPath: this.lastWriteRelPath
      },
      input
    );
  }

  /**
   * Mark the current run as having executed shell commands (or another
   * uncheckpointed mutation). The marker is persisted even when the run
   * checkpointed no file, so rewinding it still warns about a partial restore.
   */
  markShellActivity(): void {
    try {
      const manifest = this.ensureRun();
      if (manifest.shellRan) return;
      manifest.shellRan = true;
      this.run.flush();
    } catch (error) {
      // best-effort — never block the shell command
      console.warn("[checkpoint] shell marker failed:", error);
    }
  }

  /** True when a tool write of this session left `absPath` as it is now (`ToolWriteLedger`). */
  isToolAuthored(absPath: string): boolean {
    return this.toolWrites.stillAsToolLeftIt(absPath);
  }

  /** A settled shell command's changes, with ghost pre-images (`checkpoint-shell-record.ts`). */
  recordShellChanges(changes: readonly ShellObservedChange[]): ShellRecordResult {
    const run = () => this.ensureRun();
    const relocation = relocationHostFor(this.changeHost());
    return recordShellObservedChanges(relocation, this.paths, run, changes);
  }
}

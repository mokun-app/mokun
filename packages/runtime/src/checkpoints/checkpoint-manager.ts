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

import { existsSync } from "node:fs";
import path from "node:path";

import {
  lstatOrNull,
  summarizeRunFiles,
  type CheckpointFileEntry,
  type RunFileRow
} from "./checkpoint-entry.js";
import { FirstWriteAnnouncer } from "./checkpoint-first-write.js";
import { readFileHistory } from "./checkpoint-file-history.js";
import { materializePreImages, type MaterializeResult } from "./checkpoint-materialize.js";
import {
  commitModelRevert,
  resolveRevertSubjects,
  revertFailure,
  revertSuccess
} from "./checkpoint-model-revert.js";
import { CheckpointPathSpace } from "./checkpoint-paths.js";
import {
  readFileVersions,
  readPreviousVersion,
  type PreviousVersionHost
} from "./checkpoint-previous-version.js";
import { capturePreImage, fingerprintPostWrite } from "./checkpoint-record.js";
import { entryUnchangedSinceRecord } from "./checkpoint-preimage.js";
import {
  moveWithCheckpoint,
  relocateToTrash,
  type RelocationHost,
  type TrackedPath
} from "./checkpoint-relocate.js";
import { type RestoreSpace } from "./checkpoint-restore.js";
import { restoreRunManifest, undoRunFile } from "./checkpoint-rewind.js";
import { CheckpointRunStore, checkpointStoreOf, runHasContent } from "./checkpoint-run-store.js";
import { stampUserWrite, supersededEntries } from "./checkpoint-user-conflicts.js";
import { UserRunBook, type UserRunHost } from "./checkpoint-user-runs.js";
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

const MAX_RUNS = 20;
const MAX_MODEL_REVERTS_PER_RUN = 2;

export class CheckpointManager {
  // Re-bound only by `retarget` — the instance itself is a stable handle.
  private root!: string;
  /** The conversation this handle records for (stamped on every run it opens). */
  private sessionId = "";
  private store!: CheckpointRunStore;
  private paths!: CheckpointPathSpace;
  private current: CheckpointManifest | null = null;
  /** Strictly monotonic start times — same-millisecond runs must still order deterministically. */
  private lastStartedAt = 0;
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
  }

  /** Persist the active run and forget it; a run that recorded nothing leaves no trace. */
  private closeCurrentRun(): void {
    const previous = this.current;
    this.flush();
    if (previous && !runHasContent(previous)) {
      this.store.remove(previous.runId);
      this.modelRevertAttempts.delete(previous.runId);
    }
    this.current = null;
  }

  /** Start a new checkpoint run (called once per user submit). */
  beginRun(label: string): string {
    this.closeCurrentRun();
    this.userRuns.endRun();
    this.current = this.newManifest(label);
    this.pruneRuns();
    return this.current.runId;
  }

  private pruneRuns(): void {
    this.store.prune(MAX_RUNS, undefined, new Set(this.current ? [this.current.runId] : []));
  }

  private newManifest(label: string): CheckpointManifest {
    // Strictly increasing even within the same millisecond — the undo stack
    // (rewindLast/rewindTo) depends on unambiguous startedAt ordering.
    const startedAt = Math.max(Date.now(), this.lastStartedAt + 1);
    this.lastStartedAt = startedAt;
    return {
      runId: `run-${startedAt}-${Math.random().toString(36).slice(2, 6)}`,
      label: label.replace(/\s+/g, " ").trim().slice(0, 120),
      startedAt,
      ...(this.sessionId ? { sessionId: this.sessionId } : {}),
      files: []
    };
  }

  currentRunId(): string | undefined {
    return this.current?.runId;
  }

  /** This submit's pre-images written into `targetRoot` (Done-check baseline; copies only). */
  materializeCurrentRunPreImages(targetRoot: string): MaterializeResult {
    this.flush();
    if (!this.current) return { restored: 0, skipped: [] };
    return materializePreImages(
      { runDir: this.runDir(this.current), files: this.current.files },
      targetRoot
    );
  }

  private ensureRun(): CheckpointManifest {
    // Writes can happen outside an explicit submit (e.g. resumed runs) —
    // auto-open a run so they are still undoable.
    if (!this.current) this.beginRun("(untracked run)");
    return this.current!;
  }

  private runDir(manifest: CheckpointManifest): string {
    return this.store.runDir(manifest.runId);
  }

  /** Hooks the relocation strategy needs (see checkpoint-relocate.ts). */
  private relocationHost(): RelocationHost {
    return {
      runDir: (manifest) => this.runDir(manifest),
      uniqueName: (entryPath) => this.store.uniqueName(entryPath),
      push: (manifest, entry, extraRoot, callId) => this.push(manifest, entry, extraRoot, callId),
      flush: () => this.flush(),
      restoreSpace: (manifest) => this.restoreSpace(manifest),
      recordCopy: (filePath, options) => this.recordBeforeWrite(filePath, options)
    };
  }

  /** Locate a path and return the coverage verdict when it is not tracked. */
  private track(
    filePath: string,
    writeRoots: readonly string[] | undefined
  ): { located: TrackedPath } | { coverage: CheckpointCoverage } {
    const located = this.paths.locate(filePath, writeRoots ?? []);
    if (located.status === "protected") {
      return { coverage: { status: "failed", path: filePath, reason: located.reason } };
    }
    if (located.status === "untracked") {
      return { coverage: { status: "untracked", path: filePath, reason: located.reason } };
    }
    return { located };
  }

  private push(
    manifest: CheckpointManifest,
    entry: CheckpointFileEntry,
    extraRoot: string | undefined,
    callId: string | undefined
  ): void {
    if (extraRoot && !(manifest.roots ?? []).includes(extraRoot)) {
      manifest.roots = [...(manifest.roots ?? []), extraRoot];
    }
    if (callId) this.entryCalls.set(entry, callId);
    manifest.files.push(entry);
  }

  /**
   * Snapshot a write subject's pre-image before the first write of the current
   * run. Never throws — the returned coverage says what was secured.
   */
  recordBeforeWrite(filePath: string, options: RecordBeforeWriteOptions = {}): CheckpointCoverage {
    const coverage = this.snapshot(filePath, options, () => this.ensureRun());
    this.firstWrite.announce(this.current?.runId);
    return coverage;
  }

  /** Listen for the first agent write of each run (not the user's own); returns the unsubscribe. */
  onFirstWriteOfRun(listener: () => void): () => void {
    return this.firstWrite.listen(listener);
  }

  /** Snapshot a file before the USER changes it; the run it joins is chosen by `checkpoint-user-runs.ts`. */
  recordUserWrite(
    filePath: string,
    intent: UserWriteIntent,
    options: RecordBeforeWriteOptions = {}
  ): CheckpointCoverage {
    const runs: CheckpointManifest[] = [];
    const coverage = this.snapshot(filePath, options, () => {
      const run = this.userRuns.select(intent, this.userRunHost());
      runs.push(run);
      return run;
    });
    if (runs[0] && intent.writes !== undefined) {
      stampUserWrite(runs[0], filePath, intent.writes, this.paths);
      this.store.write(runs[0]);
    }
    return coverage;
  }

  private userRunHost(): UserRunHost {
    return {
      current: () => this.current,
      beginRun: (label) => this.beginRun(label),
      store: this.store,
      newManifest: (label) => this.newManifest(label),
      prune: () => this.pruneRuns(),
      superseded: (manifest) => supersededEntries(manifest, this.restoreSpace(manifest)).length > 0
    };
  }

  private snapshot(
    filePath: string,
    options: RecordBeforeWriteOptions,
    runFor: () => CheckpointManifest
  ): CheckpointCoverage {
    try {
      const tracked = this.track(filePath, options.writeRoots);
      if ("coverage" in tracked) return tracked.coverage;
      const { located } = tracked;
      const manifest = runFor();
      const active = manifest === this.current;
      if (active) this.lastWriteRelPath = located.entryPath;
      return capturePreImage({
        filePath,
        options,
        located,
        manifest,
        paths: this.paths,
        store: this.store,
        sink: {
          push: (entry) => this.push(manifest, entry, located.extraRoot, options.callId),
          flush: () => (active ? this.flush() : this.store.write(manifest))
        }
      });
    } catch (error) {
      console.warn("[checkpoint] snapshot failed:", error);
      return {
        status: "failed",
        path: filePath,
        reason: error instanceof Error ? error.message : "snapshot failed"
      };
    }
  }

  /**
   * Checkpointed delete: RELOCATE the subject into the run's trash (same
   * volume rename — O(1), no size cap) so restore renames it back. Across
   * volumes it falls back to a copied pre-image, and the caller removes the
   * original (`performed: false`). Untracked subjects are left to the caller.
   */
  removeSubject(filePath: string, options: RecordBeforeWriteOptions = {}): CheckpointedMutation {
    const tracked = this.track(filePath, options.writeRoots);
    if ("coverage" in tracked) return { coverage: tracked.coverage, performed: false };
    const { located } = tracked;
    const stat = lstatOrNull(located.abs);
    if (!stat) return { coverage: { status: "captured", path: filePath }, performed: false };
    const manifest = this.ensureRun();
    this.lastWriteRelPath = located.entryPath;
    if (relocateToTrash(this.relocationHost(), manifest, located, options.callId)) {
      this.toolWrites.note(located.abs);
      return { coverage: { status: "captured", path: filePath }, performed: true };
    }
    return {
      coverage: this.recordBeforeWrite(filePath, { ...options, requireRestorable: true }),
      performed: false
    };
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
    const source = this.track(from, options.writeRoots);
    if ("coverage" in source) return { coverage: source.coverage, performed: false };
    const target = this.track(to, options.writeRoots);
    if ("coverage" in target) return { coverage: target.coverage, performed: false };
    const result = moveWithCheckpoint(
      this.relocationHost(),
      this.ensureRun(),
      source.located,
      target.located,
      to,
      options
    );
    if (result.performed) {
      this.lastWriteRelPath = target.located.entryPath;
      this.toolWrites.note(source.located.abs);
      this.toolWrites.note(target.located.abs);
    }
    return result;
  }

  /**
   * Close one tool call: drop the entries it recorded for paths it never
   * changed (the handler rejected or failed before writing) — they would
   * otherwise show in Files Changed and "restore" nothing, or delete a later
   * unrelated file at the same path.
   */
  settleCall(callId: string): void {
    const manifest = this.current;
    if (!manifest) return;
    const space = this.restoreSpace(manifest);
    const dropped: CheckpointFileEntry[] = [];
    for (const entry of manifest.files) {
      if (this.entryCalls.get(entry) !== callId) continue;
      this.entryCalls.delete(entry);
      try {
        if (entryUnchangedSinceRecord(entry, (p) => space.toAbs(p))) dropped.push(entry);
      } catch (error) {
        // Unverifiable — keep the entry (a spurious row beats a lost pre-image).
        console.warn("[checkpoint] settle check failed:", entry.relPath, error);
      }
    }
    if (dropped.length === 0) return;
    const drop = new Set(dropped);
    manifest.files = manifest.files.filter((entry) => !drop.has(entry));
    this.store.removeSnapshots(manifest.runId, dropped);
    this.flush();
  }

  /** Capture the exact post-write state used by conflict-checked model revert. */
  recordAfterWrite(filePath: string): void {
    this.recordAfterWriteBatch([filePath]);
  }

  /** Record one tool call's complete post-write set as a single revert transaction. */
  recordAfterWriteBatch(filePaths: string[]): void {
    for (const filePath of filePaths) this.toolWrites.note(filePath);
    const manifest = this.current;
    if (!manifest) return;
    const recorded = fingerprintPostWrite(
      manifest,
      filePaths,
      this.paths,
      this.restoreSpace(manifest)
    );
    if (recorded.length > 0) {
      this.lastWriteTransactionPaths = Array.from(new Set(recorded));
      this.lastWriteRelPath = recorded[recorded.length - 1];
    }
    this.flush();
  }

  /**
   * Model-facing, current-submit-only revert. Validation is complete before any
   * mutation; fingerprints ensure user/external edits are never overwritten.
   */
  revertCurrentTransaction(input: {
    runId?: string;
    paths?: string[];
    lastTransaction?: boolean;
    cause: string;
  }): RevertTransactionResult {
    this.flush();
    const current = this.current;
    const requestedRunId = input.runId ?? current?.runId ?? "";
    const priorAttempts = this.modelRevertAttempts.get(requestedRunId) ?? 0;
    const remainingBefore = Math.max(0, MAX_MODEL_REVERTS_PER_RUN - priorAttempts);
    const base = {
      runId: requestedRunId,
      cause: input.cause,
      attemptsRemaining: Math.max(0, remainingBefore - 1)
    };
    const fail = (error: string, conflicts: string[] = []): RevertTransactionResult =>
      revertFailure({ ...base, remainingFiles: current?.files.length ?? 0 }, error, conflicts);
    if (!current || !requestedRunId || requestedRunId !== current.runId) {
      return fail("Only the active submit checkpoint can be reverted.");
    }
    if (remainingBefore <= 0) return fail("Revert budget exhausted for this submit.");
    this.modelRevertAttempts.set(requestedRunId, priorAttempts + 1);

    const resolved = resolveRevertSubjects({
      files: current.files,
      roots: current.roots ?? [],
      request: input,
      lastTransactionPaths: this.lastWriteTransactionPaths,
      lastWriteRelPath: this.lastWriteRelPath,
      paths: this.paths
    });
    if ("error" in resolved) return fail(resolved.error);
    const { subjects, preConflicts } = resolved;
    const outcome = commitModelRevert({
      files: current.files,
      subjects,
      preConflicts,
      space: this.restoreSpace(current)
    });
    if (!outcome.ok) return fail(outcome.error, outcome.conflicts);

    current.files = current.files.filter((entry) => !outcome.consumed.has(entry));
    this.store.removeSnapshots(current.runId, [...outcome.consumed]);
    // Keep the active submit manifest even when empty. A later write in this
    // same submit must reuse its finite revert budget instead of auto-opening a
    // fresh "untracked" run with a new budget.
    this.store.write(current);
    return revertSuccess({ ...base, remainingFiles: current.files.length }, outcome);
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
      this.flush();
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
    return recordShellObservedChanges(this.relocationHost(), this.paths, run, changes);
  }

  /**
   * This conversation's checkpoint runs that touched a file or carry a
   * mutation marker, newest first. Another chat's runs in the same checkout
   * are never listed — nor rewound through `rewindLast` / `rewindTo`.
   */
  listRuns(): CheckpointRunInfo[] {
    return this.store.list().filter((run) => this.ownsRun(run));
  }

  /** Legacy unstamped runs belong to everyone; stamped ones to their conversation. */
  private ownsRun(run: { sessionId?: string | undefined }): boolean {
    return run.sessionId === undefined || run.sessionId === this.sessionId;
  }

  /** A run by id — only this conversation's (a foreign id reads as unknown). */
  private readOwnRun(runId: string): CheckpointManifest | null {
    const manifest = this.store.read(runId);
    return manifest && this.ownsRun(manifest) ? manifest : null;
  }

  /**
   * Undo the most recent run: restore every entry, then consume the checkpoint
   * (repeat to go back further). A run whose restorable entries failed is
   * KEPT with exactly those entries (`incomplete`) — its data is never
   * deleted while it may still be needed.
   */
  rewindLast(): RewindResult | null {
    this.flush();
    const last = this.listRuns()[0];
    if (!last) return null;
    const manifest = this.store.read(last.runId);
    if (!manifest) return null;

    const { result, retained } = restoreRunManifest(this.restoreSpace(manifest), manifest);
    if (retained.length > 0) {
      const keep = new Set(retained);
      const kept = { ...manifest, files: manifest.files.filter((e) => keep.has(e)) };
      this.store.write(kept);
      result.incomplete = true;
      if (this.current?.runId === manifest.runId) this.current = kept;
      return result;
    }
    this.store.remove(manifest.runId);
    if (this.current?.runId === manifest.runId) this.current = null;
    return result;
  }

  /**
   * Roo-style per-message restore: unwind ALL runs from the newest down to
   * (and including) the given run. Run ids encode their start timestamp, so
   * runs newer than the target are unwound even when the target itself wrote
   * no files. Stops at a run that could not be fully restored.
   */
  rewindTo(runId: string): RewindResult[] {
    const targetTs = Number(runId.split("-")[1] ?? Number.NaN);
    const results: RewindResult[] = [];

    for (;;) {
      const newest = this.listRuns()[0];
      if (!newest) break;
      const isAtOrAfterTarget =
        newest.runId === runId || (Number.isFinite(targetTs) && newest.startedAt >= targetTs);
      if (!isAtOrAfterTarget) break;

      const result = this.rewindLast();
      if (!result) break;
      results.push(result);
      if (result.runId === runId || result.incomplete) break;
    }
    return results;
  }

  /**
   * Undo ONE path from a run (Files Changed "Undo"), leaving the rest of the
   * run — and the conversation — untouched. The path expands through the same
   * closure as rewind and model revert: a directory row brings back its whole
   * tree, and either end of a move undoes the move as a unit. Consumed
   * entries leave the review list.
   */
  revertFile(runId: string, relPath: string): RevertFileResult | { error: string } {
    this.flush();
    const manifest = this.readOwnRun(runId);
    if (!manifest) return { error: `unknown checkpoint run: ${runId}` };
    const result = undoRunFile(this.store, this.restoreSpace(manifest), manifest, relPath);
    if (this.current?.runId === manifest.runId) {
      this.current = runHasContent(manifest) ? manifest : null;
    }
    return result;
  }

  /** The file before this conversation's newest run that changed it (read only). */
  previousVersion = (filePath: string) => readPreviousVersion(this.versionHost(), filePath);

  /** Every earlier state of the file this conversation's runs kept, newest first (read only). */
  fileVersions = (filePath: string) => readFileVersions(this.versionHost(), filePath);

  /** What an undo / redo of the file would take back and re-apply (read only). */
  fileHistory = (filePath: string) => readFileHistory(this.versionHost(), filePath);

  private versionHost(): PreviousVersionHost {
    this.flush();
    return {
      listRuns: () => this.listRuns(),
      readRun: (runId) => this.readOwnRun(runId),
      runDir: (manifest) => this.runDir(manifest),
      paths: this.paths
    };
  }

  /** Paths a run changed and can still undo, first touch order (one row per path). */
  listRunFiles(runId: string): RunFileRow[] {
    const manifest = this.readOwnRun(runId);
    return manifest
      ? summarizeRunFiles(manifest.files, (relPath) => this.paths.keyOf(relPath))
      : [];
  }

  // ── Internals ──────────────────────────────────────────────────────────

  private restoreSpace(manifest: CheckpointManifest): RestoreSpace {
    const roots = manifest.roots ?? [];
    return {
      runDir: this.runDir(manifest),
      toAbs: (entryPath) => this.paths.restoreTarget(entryPath, roots),
      rootOf: (entryPath) => this.paths.rootOf(entryPath, roots),
      keyOf: (entryPath) => this.paths.keyOf(entryPath),
      kept: (entryPath) => this.paths.kept(entryPath)
    };
  }

  /** Persist the active run — or drop its dir once pruning left nothing to restore. */
  private flush(): void {
    const manifest = this.current;
    if (!manifest) return;
    try {
      if (runHasContent(manifest)) this.store.write(manifest);
      else if (existsSync(this.runDir(manifest))) this.store.remove(manifest.runId);
    } catch (error) {
      console.warn("[checkpoint] manifest flush failed:", error);
    }
  }
}

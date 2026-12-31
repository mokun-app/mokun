/**
 * The recorded runs of one conversation: listing, rewinding, per-file Undo and
 * the earlier versions of a file.
 */
import type { RunNetChanges } from "../contracts/run-net-changes.js";
import { runNetChanges } from "./checkpoint-net-changes.js";
import { summarizeRunFiles, type RunFileRow } from "./checkpoint-entry.js";
import type { CheckpointActiveRun } from "./checkpoint-active-run.js";
import { changedSinceRuns, changedUnder } from "./checkpoint-changed-since.js";
import { discardedFiles, noteDiscarded } from "./checkpoint-before-state.js";
import { readFileHistory } from "./checkpoint-file-history.js";
import {
  changedSinceUndo,
  findUndone,
  redoRunFile,
  type RedoPlace
} from "./checkpoint-file-redo.js";
import type { CheckpointPathSpace } from "./checkpoint-paths.js";
import {
  readFileVersions,
  readPreviousVersion,
  readRunFileChange,
  type PreviousVersionHost
} from "./checkpoint-previous-version.js";
import { restoreSpaceFor, type RestoreSpace } from "./checkpoint-restore.js";
import {
  previewRewind,
  rewindRun,
  rewindRunsTo,
  undoRunFile,
  type RewindHost
} from "./checkpoint-rewind.js";
import {
  changedSinceRewind,
  forgetRewound,
  undoRewind,
  type RewindUndoResult
} from "./checkpoint-rewind-undo.js";
import { runHasContent, type CheckpointRunStore } from "./checkpoint-run-store.js";
import type {
  CheckpointManifest,
  CheckpointRunInfo,
  RevertFileResult,
  RewindResult,
  UndoneRunFiles
} from "./checkpoint-types.js";

/** What a review reads from the manager that owns the runs; re-read on every use, so a re-root applies. */
export interface RunReviewScope {
  /** The conversation the runs are stamped with. */
  sessionId(): string;
  store(): CheckpointRunStore;
  paths(): CheckpointPathSpace;
  readonly run: CheckpointActiveRun;
}

export class CheckpointRunReview {
  constructor(private readonly scope: RunReviewScope) {}

  private get sessionId(): string {
    return this.scope.sessionId();
  }

  private get store(): CheckpointRunStore {
    return this.scope.store();
  }

  private get paths(): CheckpointPathSpace {
    return this.scope.paths();
  }

  private get run(): CheckpointActiveRun {
    return this.scope.run;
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
    this.run.flush();
    const last = this.listRuns()[0];
    if (!last) return null;
    const manifest = this.store.read(last.runId);
    return manifest ? rewindRun(this.rewindHost(), manifest) : null;
  }

  /** Per-message restore: the agent's runs down to the given one, sparing `keep` (`rewindRunsTo`). */
  rewindTo(runId: string, keep: readonly string[] = []): RewindResult[] {
    this.run.flush();
    this.forgetRewind();
    return rewindRunsTo(this.rewindHost(), runId, keep);
  }

  /** The files `rewindTo` would put back, and whether that rewind could be undone. */
  previewRewind(runId: string): { files: string[]; undoable: boolean } {
    this.run.flush();
    return previewRewind(this.rewindHost(), runId);
  }

  private rewoundRunIds(): string[] {
    return this.store.rewoundRunIds(this.sessionId);
  }

  /** What `undoRewind` would overwrite although something wrote it after the rewind. */
  changedSinceRewind(): string[] {
    return changedSinceRewind(this.rewindHost(), this.rewoundRunIds());
  }

  /** Put the last `rewindTo` back; null when nothing of it is stored any more. */
  undoRewind(): RewindUndoResult | null {
    const runIds = this.rewoundRunIds();
    return runIds.length > 0 ? undoRewind(this.rewindHost(), runIds) : null;
  }

  /** The last `rewindTo` stands: drop what its undo would need. */
  forgetRewind(): void {
    forgetRewound(this.store, this.rewoundRunIds());
  }

  /** What `rewindTo` (or `revertFile` of `relPath`) would overwrite although something else wrote it last. */
  changedSince(runId: string, relPath?: string): string[] {
    this.run.flush();
    const host = this.rewindHost();
    return relPath === undefined
      ? changedSinceRuns(host, runId)
      : changedUnder(host, runId, relPath);
  }

  private rewindHost(): RewindHost {
    return {
      store: this.store,
      listRuns: () => this.listRuns(),
      restoreSpace: (manifest) => this.restoreSpace(manifest),
      paths: this.paths,
      rewritten: (runId, manifest) => {
        if (this.run.current?.runId === runId) this.run.current = manifest;
      }
    };
  }

  /**
   * Undo ONE path from a run (Files Changed "Undo"), leaving the rest of the
   * run — and the conversation — untouched. The path expands through the same
   * closure as rewind and model revert: a directory row brings back its whole
   * tree, and either end of a move undoes the move as a unit. Consumed
   * entries leave the review list.
   */
  revertFile(runId: string, relPath: string): RevertFileResult | { error: string } {
    this.run.flush();
    const manifest = this.readOwnRun(runId);
    if (!manifest) return { error: `unknown checkpoint run: ${runId}` };
    const result = undoRunFile(this.place(manifest), manifest, relPath);
    this.adopt(manifest);
    return result;
  }

  /** Put a change `revertFile` took back into the file and the run again. */
  redoFile(runId: string, relPath: string): RevertFileResult | { error: string } {
    this.run.flush();
    const manifest = this.readOwnRun(runId);
    if (!manifest) return { error: `unknown checkpoint run: ${runId}` };
    const result = redoRunFile(this.place(manifest), manifest, relPath);
    this.adopt(manifest);
    return result;
  }

  /** What `redoFile` would overwrite although something wrote it after the undo. */
  changedSinceUndo(runId: string, relPath: string): string[] {
    const manifest = this.readOwnRun(runId);
    if (!manifest) return [];
    const space = this.restoreSpace(manifest);
    const file = findUndone(manifest, relPath, space);
    return file ? changedSinceUndo(space, file) : [];
  }

  /**
   * The files of a run whose change is not on disk: `paths` were undone and can be put back, as
   * their undo named them; `discarded` went back another way (`discardedFiles`).
   */
  undoneFiles(runId: string): UndoneRunFiles {
    this.run.flush();
    const manifest = this.readOwnRun(runId);
    if (!manifest) return { paths: [], discarded: [] };
    return {
      paths: manifest.undone?.map((file) => file.path) ?? [],
      discarded: discardedFiles(this.rewindHost(), runId)
    };
  }

  /** The user discarded their changes to `filePath` (absolute, a folder with its files): remembered on the runs. */
  noteDiscarded(filePath: string): void {
    this.run.flush();
    noteDiscarded(this.rewindHost(), filePath);
  }

  /** What the run left behind, file by file (`runNetChanges`); undefined for an unknown run. */
  netChanges(runId: string, listed: readonly string[]): RunNetChanges | undefined {
    this.run.flush();
    const manifest = this.readOwnRun(runId);
    return manifest
      ? runNetChanges(manifest, this.restoreSpace(manifest), this.paths, listed)
      : undefined;
  }

  private place(manifest: CheckpointManifest): RedoPlace {
    return { store: this.store, space: this.restoreSpace(manifest), paths: this.paths };
  }

  /** The active run reads as `manifest` after one of its files changed hands. */
  private adopt(manifest: CheckpointManifest): void {
    if (this.run.current?.runId !== manifest.runId) return;
    this.run.current = runHasContent(manifest) ? manifest : null;
  }

  /** The file before this conversation's newest run that changed it (read only). */
  previousVersion = (filePath: string) => readPreviousVersion(this.versionHost(), filePath);

  /** The file before and after one run (read only). */
  runFileChange = (runId: string, filePath: string) =>
    readRunFileChange(this.versionHost(), runId, filePath);

  /** Every earlier state of the file this conversation's runs kept, newest first (read only). */
  fileVersions = (filePath: string) => readFileVersions(this.versionHost(), filePath);

  /** What an undo / redo of the file would take back and re-apply (read only). */
  fileHistory = (filePath: string) => readFileHistory(this.versionHost(), filePath);

  private versionHost(): PreviousVersionHost {
    this.run.flush();
    return {
      listRuns: () => this.listRuns(),
      readRun: (runId) => this.readOwnRun(runId),
      runDir: (manifest) => this.run.runDir(manifest),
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

  restoreSpace(manifest: CheckpointManifest): RestoreSpace {
    return restoreSpaceFor(this.paths, this.run.runDir(manifest), manifest);
  }
}

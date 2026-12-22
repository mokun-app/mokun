/**
 * The write path for edits the USER makes in the built-in editor.
 *
 * Class of concern: a file write that skips the checkpoint plane is invisible to
 * `/rewind` — and worse, a later rewind silently overwrites it, because the
 * restore has no snapshot of the user's version. A client calling
 * `String.write(toFile:)` directly is exactly that hole. Manual edits
 * enter through the same choke point as tool writes: sandbox check first,
 * `recordBeforeWrite` second, write third.
 *
 * Deliberately NOT a tool: the model must not be able to invoke it. It is the
 * GUI's write, gated on the user pressing Save.
 *
 * The explorer's file operations (new file/folder, rename/move, duplicate,
 * delete) are the same class and live here too: every one is sandbox-checked
 * and recorded in the checkpoint plane before it touches disk, so a GUI delete
 * is as undoable as the agent's.
 */

import { existsSync, lstatSync, readFileSync, realpathSync, statSync } from "node:fs";
import { cp, mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { FileLock, validateSandbox, validateWriteTarget } from "./workspace-write/guards.js";
import { writeFileAtomicAsync } from "../utils/atomic-write.js";
import {
  canonicalizeFsPath,
  LEGACY_CHECKPOINT_STORE_SEGMENTS,
  relativeInside
} from "./workspace-write/path-identity.js";
import { unknownErrorMessage, noteSuppressedError } from "../utils/unknown-error.js";
import { trimTrailing } from "../utils/char-trim.js";

export interface WorkspaceUserWriteOptions {
  workspaceRoot: string;
  /** Workspace-relative path. Absolute paths and traversal are refused. */
  relativePath: string;
  /** Bytes are written as they are (an image the Design tab places beside a page). */
  content: string | Uint8Array;
  /**
   * The editor's load-time mtime. When the file on disk is newer, someone else
   * (the agent) wrote it in the meantime and we refuse rather than clobber.
   */
  expectedModifiedAtMs?: number;
  /**
   * The file text `content` was derived from. When the file differs at write
   * time, a write landed between the read and now and this one would erase it:
   * refused as a conflict.
   */
  expectedContent?: string;
  /** The user answered "overwrite anyway" to the conflict prompt. */
  force?: boolean;
  checkpointManager?: { recordBeforeWrite(filePath: string): void };
}

export interface WorkspaceUserWriteResult {
  success: boolean;
  error?: string;
  /** True when the refusal was a concurrent-write conflict, not a hard failure. */
  conflict?: boolean;
  /** mtime after a successful write — the editor's new baseline. */
  modifiedAtMs?: number;
}

/**
 * Filesystem mtimes are coarse; ignore sub-second jitter around equality.
 * @provenance design
 */
const MTIME_TOLERANCE_MS = 1_000;

export async function writeWorkspaceFileForUser(
  options: WorkspaceUserWriteOptions
): Promise<WorkspaceUserWriteResult> {
  const { workspaceRoot, relativePath, content } = options;

  if (!relativePath.trim()) {
    return { success: false, error: "path is required" };
  }
  if (path.isAbsolute(relativePath)) {
    return { success: false, error: "path must be workspace-relative" };
  }

  const root = path.resolve(workspaceRoot);
  let absPath: string;
  try {
    absPath = validateWriteTarget(root, relativePath);
  } catch (error) {
    return {
      success: false,
      error: unknownErrorMessage(error, "path is outside the workspace")
    };
  }

  if (!options.checkpointManager) {
    return { success: false, error: "checkpoint manager is required for user writes" };
  }

  // The agent's writes take this same lock, so a save cannot interleave with one.
  await FileLock.acquire(absPath);
  try {
    const conflict = detectWriteConflict(absPath, options);
    if (conflict) return conflict;

    // Snapshot BEFORE touching the file, so /rewind can restore the pre-edit
    // version. Order matters: a snapshot taken after the write is worthless.
    options.checkpointManager.recordBeforeWrite(
      path.relative(root, absPath).split(path.sep).join("/")
    );

    try {
      await writeFileAtomicAsync(absPath, content, {
        followSymlinks: true
      });
      return { success: true, modifiedAtMs: statSync(absPath).mtimeMs };
    } catch (error) {
      return { success: false, error: unknownErrorMessage(error) };
    }
  } finally {
    FileLock.release(absPath);
  }
}

/** The editor's baseline no longer matches the disk: a write landed since it read the file. */
function detectWriteConflict(
  absPath: string,
  options: WorkspaceUserWriteOptions
): WorkspaceUserWriteResult | null {
  if (options.force || !existsSync(absPath)) return null;
  if (options.expectedModifiedAtMs !== undefined) {
    try {
      const currentMs = statSync(absPath).mtimeMs;
      if (currentMs - options.expectedModifiedAtMs > MTIME_TOLERANCE_MS) {
        return {
          success: false,
          conflict: true,
          error: "File changed on disk since it was opened",
          modifiedAtMs: currentMs
        };
      }
    } catch (error) {
      // unreadable stat — fall through and let the write report the real error
      noteSuppressedError("workspace-user-write.writeWorkspaceFileForUser", error, "probe");
    }
  }
  if (options.expectedContent !== undefined) {
    try {
      if (readFileSync(absPath, "utf8") !== options.expectedContent) {
        return {
          success: false,
          conflict: true,
          error: "File changed on disk since it was read",
          modifiedAtMs: statSync(absPath).mtimeMs
        };
      }
    } catch (error) {
      return { success: false, error: unknownErrorMessage(error) };
    }
  }
  return null;
}

export type WorkspaceFileOperationKind =
  "createFile" | "createFolder" | "rename" | "duplicate" | "delete";

export const WORKSPACE_FILE_OPERATION_KINDS: readonly WorkspaceFileOperationKind[] = [
  "createFile",
  "createFolder",
  "rename",
  "duplicate",
  "delete"
];

/** The checkpoint surface explorer operations need (the real CheckpointManager). */
export interface UserFileOperationCheckpointSink {
  recordBeforeWrite(filePath: string): unknown;
  removeSubject?(filePath: string): {
    coverage: { status: string; reason?: string };
    performed: boolean;
  };
  moveSubject?(
    from: string,
    to: string
  ): { coverage: { status: string; reason?: string }; performed: boolean };
  currentRunId?(): string | undefined;
}

/** The sink an extra write root needs from the real manager: calls accept `writeRoots`. */
export interface RootedCheckpointManager {
  recordBeforeWrite(filePath: string, options?: RootedCheckpointOptions): unknown;
  removeSubject?: (
    filePath: string,
    options?: RootedCheckpointOptions
  ) => { coverage: { status: string; reason?: string }; performed: boolean };
  moveSubject?: (
    from: string,
    to: string,
    options?: RootedCheckpointOptions
  ) => { coverage: { status: string; reason?: string }; performed: boolean };
  currentRunId?: () => string | undefined;
}

interface RootedCheckpointOptions {
  writeRoots?: readonly string[];
}

/**
 * A sink for operations rooted at `root`, a write root OUTSIDE the manager's
 * own workspace (the chat working folder): the operation's root-relative
 * subjects enter the checkpoint plane as absolute paths under that root.
 */
export function checkpointSinkForRoot(
  manager: RootedCheckpointManager,
  root: string
): UserFileOperationCheckpointSink {
  const options: RootedCheckpointOptions = { writeRoots: [root] };
  const abs = (rel: string) => path.join(root, rel);
  const { removeSubject, moveSubject, currentRunId } = manager;
  return {
    recordBeforeWrite: (rel) => manager.recordBeforeWrite(abs(rel), options),
    ...(removeSubject
      ? { removeSubject: (rel: string) => removeSubject.call(manager, abs(rel), options) }
      : {}),
    ...(moveSubject
      ? {
          moveSubject: (from: string, to: string) =>
            moveSubject.call(manager, abs(from), abs(to), options)
        }
      : {}),
    ...(currentRunId ? { currentRunId: () => currentRunId.call(manager) } : {})
  };
}

export interface WorkspaceFileOperationOptions {
  workspaceRoot: string;
  op: WorkspaceFileOperationKind;
  /** Workspace-relative subject. */
  relativePath: string;
  /** Destination for rename; optional explicit target for duplicate. */
  newRelativePath?: string;
  /** Initial content for createFile. */
  content?: string;
  checkpointManager?: UserFileOperationCheckpointSink;
}

export interface WorkspaceFileOperationResult {
  success: boolean;
  error?: string;
  /** The resulting path: the created/renamed/duplicated subject, or the deleted one. */
  path?: string;
  /** Checkpoint run holding the undo entry (`revertCheckpointFile` with `path`). */
  runId?: string;
}

/**
 * Git internals and checkpoint storage are never explorer subjects, under any
 * spelling: a case alias on a case-folding volume or a symlinked parent
 * names the same object.
 */
function isProtectedSubject(root: string, abs: string): boolean {
  const subject = canonicalizeFsPath(abs);
  return [".git", path.join(...LEGACY_CHECKPOINT_STORE_SEGMENTS)].some(
    (protectedRel) =>
      relativeInside(canonicalizeFsPath(path.join(root, protectedRel)), subject) !== null
  );
}

function resolveSubject(
  root: string,
  relativePath: string | undefined,
  label: string
): { abs: string; rel: string } | { error: string } {
  const rel = trimTrailing((relativePath ?? "").trim().replace(/\\/g, "/"), "/");
  if (!rel) return { error: `${label} is required` };
  if (path.isAbsolute(rel)) return { error: `${label} must be workspace-relative` };
  if (rel.split("/").some((segment) => segment === "" || segment === "." || segment === "..")) {
    return { error: `${label} is not a valid workspace path` };
  }
  try {
    const abs = validateSandbox(root, rel);
    return isProtectedSubject(root, abs)
      ? { error: `${label} is protected: ${rel}` }
      : { abs, rel };
  } catch (error) {
    return { error: unknownErrorMessage(error, `${label} is outside the workspace`) };
  }
}

function pathExists(abs: string): boolean {
  try {
    lstatSync(abs);
    return true;
  } catch (error) {
    noteSuppressedError("workspace-user-write.pathExists", error, "probe");
    return false;
  }
}

/** Same file under a different spelling (case-only rename on a case-folding volume). */
function sameExistingFile(a: string, b: string): boolean {
  try {
    return realpathSync(a) === realpathSync(b);
  } catch (error) {
    noteSuppressedError("workspace-user-write.sameExistingFile", error, "probe");
    return false;
  }
}

/** `name copy.ext`, `name copy 2.ext`, … beside the source. */
export function duplicateTargetPath(rel: string, exists: (candidate: string) => boolean): string {
  const dir = path.posix.dirname(rel);
  const base = path.posix.basename(rel);
  const dot = base.lastIndexOf(".");
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const ext = dot > 0 ? base.slice(dot) : "";
  for (let n = 1; n < 1000; n += 1) {
    const name = `${stem} copy${n === 1 ? "" : ` ${n}`}${ext}`;
    const candidate = dir === "." ? name : `${dir}/${name}`;
    if (!exists(candidate)) return candidate;
  }
  return `${dir === "." ? "" : `${dir}/`}${stem} copy ${Date.now()}${ext}`;
}

function refusedByCoverage(
  coverage: { status: string; reason?: string },
  rel: string
): string | null {
  return coverage.status === "failed"
    ? `Could not record an undo point for ${rel}: ${coverage.reason ?? "snapshot failed"}`
    : null;
}

export async function applyWorkspaceFileOperationForUser(
  options: WorkspaceFileOperationOptions
): Promise<WorkspaceFileOperationResult> {
  const root = path.resolve(options.workspaceRoot);
  const sink = options.checkpointManager;
  if (!sink)
    return { success: false, error: "checkpoint manager is required for user file operations" };
  const subject = resolveSubject(root, options.relativePath, "path");
  if ("error" in subject) return { success: false, error: subject.error };
  const done = (resultPath: string): WorkspaceFileOperationResult => {
    const runId = sink.currentRunId?.();
    return { success: true, path: resultPath, ...(runId ? { runId } : {}) };
  };

  try {
    switch (options.op) {
      case "createFile":
      case "createFolder": {
        if (pathExists(subject.abs))
          return { success: false, error: `Already exists: ${subject.rel}` };
        sink.recordBeforeWrite(subject.rel);
        if (options.op === "createFolder") {
          await mkdir(subject.abs, { recursive: true });
        } else {
          await mkdir(path.dirname(subject.abs), { recursive: true });
          await writeFile(subject.abs, options.content ?? "", { encoding: "utf8", flag: "wx" });
        }
        return done(subject.rel);
      }

      case "rename": {
        const target = resolveSubject(root, options.newRelativePath, "newPath");
        if ("error" in target) return { success: false, error: target.error };
        if (target.rel === subject.rel) return done(subject.rel);
        if (!pathExists(subject.abs)) return { success: false, error: `Not found: ${subject.rel}` };
        if (`${target.rel}/`.startsWith(`${subject.rel}/`)) {
          return { success: false, error: "Cannot move a folder into itself" };
        }
        if (pathExists(target.abs) && !sameExistingFile(subject.abs, target.abs)) {
          return { success: false, error: `Already exists: ${target.rel}` };
        }
        if (sink.moveSubject) {
          const { coverage, performed } = sink.moveSubject(subject.rel, target.rel);
          const refusal = refusedByCoverage(coverage, target.rel);
          if (refusal) return { success: false, error: refusal };
          if (performed) return done(target.rel);
        } else {
          sink.recordBeforeWrite(subject.rel);
          sink.recordBeforeWrite(target.rel);
        }
        await mkdir(path.dirname(target.abs), { recursive: true });
        await rename(subject.abs, target.abs);
        return done(target.rel);
      }

      case "duplicate": {
        if (!pathExists(subject.abs)) return { success: false, error: `Not found: ${subject.rel}` };
        const requested = options.newRelativePath?.trim()
          ? options.newRelativePath
          : duplicateTargetPath(subject.rel, (candidate) => pathExists(path.join(root, candidate)));
        const target = resolveSubject(root, requested, "newPath");
        if ("error" in target) return { success: false, error: target.error };
        if (pathExists(target.abs))
          return { success: false, error: `Already exists: ${target.rel}` };
        sink.recordBeforeWrite(target.rel);
        await cp(subject.abs, target.abs, { recursive: true, errorOnExist: true, force: false });
        return done(target.rel);
      }

      case "delete": {
        if (!pathExists(subject.abs)) return { success: false, error: `Not found: ${subject.rel}` };
        if (sink.removeSubject) {
          const { coverage, performed } = sink.removeSubject(subject.rel);
          const refusal = refusedByCoverage(coverage, subject.rel);
          if (refusal) return { success: false, error: refusal };
          if (performed) return done(subject.rel);
        } else {
          sink.recordBeforeWrite(subject.rel);
        }
        await rm(subject.abs, { recursive: true, force: true });
        return done(subject.rel);
      }
    }
  } catch (error) {
    return { success: false, error: unknownErrorMessage(error) };
  }
  return { success: false, error: `Unknown operation: ${String(options.op)}` };
}

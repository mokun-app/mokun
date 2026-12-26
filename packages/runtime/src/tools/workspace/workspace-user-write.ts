/**
 * The write path for edits the USER makes in the built-in editor.
 *
 * Class of concern: a file write that skips the checkpoint plane cannot be
 * undone, and a later rewind cannot know the user's version is newer. A client
 * calling `String.write(toFile:)` directly is exactly that hole. Manual edits
 * go sandbox check first, user-change record second (`checkpoint-user-runs.ts`,
 * never the agent's run), write third, then the record is settled with what
 * landed.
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
import { FileLock, validateSandbox, validateWriteTarget } from "../../workspace/guards.js";
import { writeFileAtomicAsync } from "../../utils/atomic-write.js";
import {
  canonicalizeFsPath,
  LEGACY_CHECKPOINT_STORE_SEGMENTS,
  relativeInside
} from "../../utils/path-identity.js";
import { unknownErrorMessage, noteSuppressedError } from "../../utils/unknown-error.js";
import { trimTrailing } from "../../utils/char-trim.js";
import type { UserChangeRecorder } from "../../checkpoints/checkpoint-user-runs.js";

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
  userChange?: UserChangeRecorder;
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

  const change = options.userChange;
  if (!change) {
    return { success: false, error: "checkpoint manager is required for user writes" };
  }

  // The agent's writes take this same lock, so a save cannot interleave with one.
  await FileLock.acquire(absPath);
  try {
    const conflict = detectWriteConflict(absPath, options);
    if (conflict) return conflict;

    // Snapshot BEFORE touching the file, so /rewind can restore the pre-edit
    // version. Order matters: a snapshot taken after the write is worthless.
    change.record(absPath);

    try {
      await writeFileAtomicAsync(absPath, content, {
        followSymlinks: true
      });
      change.settle();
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

export interface WorkspaceFileOperationOptions {
  workspaceRoot: string;
  op: WorkspaceFileOperationKind;
  /** Workspace-relative subject. */
  relativePath: string;
  /** Destination for rename; optional explicit target for duplicate. */
  newRelativePath?: string;
  /** Initial content for createFile. */
  content?: string;
  userChange?: UserChangeRecorder;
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

/** Copies a file or folder beside itself, or to the path asked for. */
async function duplicateEntry(
  root: string,
  change: UserChangeRecorder,
  subject: Exclude<ReturnType<typeof resolveSubject>, { error: string }>,
  newRelativePath: string | undefined
): Promise<{ path: string } | { error: string }> {
  if (!pathExists(subject.abs)) return { error: `Not found: ${subject.rel}` };
  const requested = newRelativePath?.trim()
    ? newRelativePath
    : duplicateTargetPath(subject.rel, (candidate) => pathExists(path.join(root, candidate)));
  const target = resolveSubject(root, requested, "newPath");
  if ("error" in target) return { error: target.error };
  if (pathExists(target.abs)) return { error: `Already exists: ${target.rel}` };
  change.record(path.join(root, target.rel));
  await cp(subject.abs, target.abs, { recursive: true, errorOnExist: true, force: false });
  return { path: target.rel };
}

export async function applyWorkspaceFileOperationForUser(
  options: WorkspaceFileOperationOptions
): Promise<WorkspaceFileOperationResult> {
  const root = path.resolve(options.workspaceRoot);
  const change = options.userChange;
  if (!change)
    return { success: false, error: "checkpoint manager is required for user file operations" };
  const subject = resolveSubject(root, options.relativePath, "path");
  if ("error" in subject) return { success: false, error: subject.error };
  const at = (rel: string) => path.join(root, rel);
  const done = (resultPath: string): WorkspaceFileOperationResult => {
    change.settle();
    const runId = change.runId();
    return { success: true, path: resultPath, ...(runId ? { runId } : {}) };
  };

  try {
    switch (options.op) {
      case "createFile":
      case "createFolder": {
        if (pathExists(subject.abs))
          return { success: false, error: `Already exists: ${subject.rel}` };
        change.record(at(subject.rel));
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
        const { coverage, performed } = change.move(at(subject.rel), at(target.rel));
        const refusal = refusedByCoverage(coverage, target.rel);
        if (refusal) return { success: false, error: refusal };
        if (performed) return done(target.rel);
        await mkdir(path.dirname(target.abs), { recursive: true });
        await rename(subject.abs, target.abs);
        return done(target.rel);
      }

      case "duplicate": {
        const copy = await duplicateEntry(root, change, subject, options.newRelativePath);
        return "error" in copy ? { success: false, error: copy.error } : done(copy.path);
      }

      case "delete": {
        if (!pathExists(subject.abs)) return { success: false, error: `Not found: ${subject.rel}` };
        const { coverage, performed } = change.remove(at(subject.rel));
        const refusal = refusedByCoverage(coverage, subject.rel);
        if (refusal) return { success: false, error: refusal };
        if (performed) return done(subject.rel);
        await rm(subject.abs, { recursive: true, force: true });
        return done(subject.rel);
      }
    }
  } catch (error) {
    return { success: false, error: unknownErrorMessage(error) };
  }
  return { success: false, error: `Unknown operation: ${String(options.op)}` };
}

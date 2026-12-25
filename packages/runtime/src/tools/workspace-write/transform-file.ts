/**
 * Read-modify-write of one existing workspace file under the write plane's
 * guards: write-sandbox validation, the session read-state guard, the per-file
 * lock, and the atomic temp+rename commit. Structured editors (notebook cells)
 * compute the new bytes from the current bytes through `transform`.
 *
 * The checkpoint pre-image is captured by the executor before dispatch (the
 * tool's `TOOL_EFFECTS` row) — this primitive never writes outside that path.
 */

import { readFile } from "node:fs/promises";

import { writeFileAtomicAsync } from "../../utils/atomic-write.js";
import { recordWritten } from "./edit-preflight.js";
import { FileLock, validateSandbox, type ReadStateTracker } from "../../workspace/guards.js";
import { decodeTextFile, encodeTextFile } from "../../utils/text-file-codec.js";

export interface TransformFileInput<T> {
  workspaceRoot: string;
  relativePath: string;
  /** Write roots beside the workspace (never read-only roots). */
  extraRoots: string[];
  tracker?: ReadStateTracker;
  /** Returns the new content, or `{ error }` to leave the file untouched. */
  transform: (current: string) => { content: string; value: T } | { error: string };
}

export type TransformFileResult<T> =
  | { ok: true; absPath: string; before: string; after: string; value: T }
  | { ok: false; error: string };

export async function transformWorkspaceFile<T>(
  input: TransformFileInput<T>
): Promise<TransformFileResult<T>> {
  const { relativePath, tracker } = input;
  const absPath = validateSandbox(input.workspaceRoot, relativePath, input.extraRoots, {
    access: "write"
  });
  if (tracker?.isExternallyModified(absPath)) {
    return {
      ok: false,
      error: `File "${relativePath}" was modified outside the agent. Read it again before editing.`
    };
  }
  // Addressed edits (cell index, id) are only safe against the version the
  // agent saw — unlike text matching, they cannot self-validate.
  if (tracker && (await tracker.isStale(absPath))) {
    return {
      ok: false,
      error: `File "${relativePath}" must be read (or re-read after changes) before editing.`
    };
  }
  await FileLock.acquire(absPath);
  try {
    let bytes: Buffer;
    try {
      bytes = await readFile(absPath);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      return {
        ok: false,
        error: code === "ENOENT" ? `File "${relativePath}" does not exist.` : String(error)
      };
    }
    const decoded = decodeTextFile(bytes);
    if (!decoded.ok) return { ok: false, error: decoded.error };
    const before = decoded.text;
    const next = input.transform(before);
    if ("error" in next) return { ok: false, error: next.error };
    if (next.content !== before) {
      const encoded = encodeTextFile(next.content, decoded.codec);
      if (!encoded.ok) return { ok: false, error: encoded.error };
      await writeFileAtomicAsync(absPath, encoded.bytes, { followSymlinks: true });
    }
    await recordWritten(tracker, absPath);
    return { ok: true, absPath, before, after: next.content, value: next.value };
  } finally {
    FileLock.release(absPath);
  }
}

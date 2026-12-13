import { NO_CHANGE_NOTE } from "./diff-preview.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export interface WriteFileResult {
  success: true;
  path: string;
  bytes: number;
  warning?: string;
  /** How the stored text differs from the text the caller sent; absent when it is byte-identical. */
  stored_differs?: string[];
  /** Soft structural findings — file was still written. */
  structure_issues?: string[];
  /** Append only: one `\n` was written before the content (counted in `bytes`) so lines are not glued. Routine, not a warning. */
  boundary_newline_inserted?: boolean;
  /** Set when create overwrote an existing path (host upgrade path). */
  host_upgrade?: "create_overwrite";
}

export type CreateFileResult = WriteFileResult;
export type AppendFileResult = WriteFileResult;

export interface EditFileSuccess {
  success: true;
  path: string;
  /** Model-facing stats only — unified diffs stay UI-only via attachUiDiff. */
  additions: number;
  deletions: number;
  strategy?: string;
  warning?: string;
  stored_differs?: string[];
  /** The edit matched but the file is byte-identical; nothing was written. */
  unchanged?: true;
  structure_issues?: string[];
  /** Present when this result came from replaceMany. */
  edits_requested?: number;
  edits_applied?: number;
  /**
   * Resulting lines around the change, numbered — present whenever a tolerant
   * strategy or chrome stripping matched, so the model sees what it changed.
   */
  edited_region?: string;
}

export type EditFileResult = EditFileSuccess;

/** A matched edit that left the file as it was — reported, never counted as an applied change. */
export function unchangedEditResult(path: string, strategy: string): EditFileSuccess {
  return {
    success: true,
    path,
    additions: 0,
    deletions: 0,
    strategy,
    unchanged: true,
    warning: NO_CHANGE_NOTE
  };
}

/** Compatibility reader for pre-atomic persisted tool results. New writes never emit this shape. */
export function isPartialReplaceCommit(output: string): boolean {
  const trimmed = output.trim();
  if (!trimmed.startsWith("{")) return false;
  try {
    const parsed = JSON.parse(trimmed) as {
      success?: unknown;
      partial?: unknown;
      edits_applied?: unknown;
    };
    return (
      parsed.success === false &&
      parsed.partial === true &&
      typeof parsed.edits_applied === "number" &&
      parsed.edits_applied > 0
    );
  } catch (error) {
    noteSuppressedError("write-results.isPartialReplaceCommit", error, "probe");
    return false;
  }
}

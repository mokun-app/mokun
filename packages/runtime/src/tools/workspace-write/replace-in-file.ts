/**
 * Search/replace edits to one file: the tolerant cascade, the write checks and
 * the commit, for one edit or several applied in one pass.
 */

import { cascadeReplace, describeEditedRegion } from "../../utils/replacers.js";
import { writeFileAtomicAsync } from "../../utils/atomic-write.js";
import { encodeEditable, readTextFile } from "../../utils/text-file-codec.js";
import { FileLock, type ReadStateTracker } from "../../workspace/guards.js";
import type { OfferedTools } from "../tool-result/tool-diagnostic-envelope.js";
import { planReplaceBatch } from "./batch.js";
import { countLineChanges } from "./diff-preview.js";
import { ensureEditable, recordWritten } from "./edit-preflight.js";
import { buildReplaceDiagnosticError } from "./replace-diagnostic-error.js";
import type { FileEdit } from "./replace-across-files.js";
import { assertJsonAppendAllowed, assessWriteStructure } from "./structural-validation.js";
import { prepareWriteContent, storedDiffersField } from "./write-content.js";
import { unchangedEditResult, type EditFileResult } from "./write-results.js";

export interface ReplaceContext {
  /** The absolute, write-checked path of a model-facing one. */
  resolvePath: (relativePath: string) => string;
  tracker: ReadStateTracker | undefined;
}

/**
 * Replace text via the tolerant cascade (exact → EOL → punctuation-fold →
 * line-trim → indent-flex → unique-fragment → block-anchor). Whitespace and
 * typographic punctuation only — no semantic fuzzy.
 */
export async function replaceInFile(
  context: ReplaceContext,
  relativePath: string,
  oldText: string,
  newText: string,
  options?: { replaceAll?: boolean; offered?: OfferedTools }
): Promise<EditFileResult> {
  assertJsonAppendAllowed(relativePath, "", options?.offered);
  const absPath = context.resolvePath(relativePath);
  await ensureEditable(context.tracker, absPath, relativePath);

  await FileLock.acquire(absPath);
  try {
    const file = await readTextFile(absPath);
    const oldContent = file.text;
    const result = cascadeReplace(oldContent, oldText, newText, undefined, {
      replaceAll: options?.replaceAll === true
    });
    if (!result.ok) {
      const label =
        result.kind === "ambiguous"
          ? `workspace_replace failed: ambiguous old_string in ${relativePath}`
          : `workspace_replace failed: old_string not found in ${relativePath}`;
      throw buildReplaceDiagnosticError({
        relativePath,
        label,
        kind: result.kind === "ambiguous" ? "ambiguous_match" : "match_miss",
        oldString: oldText,
        diagnosis: result.diagnosis,
        preview: result.preview,
        ...(result.suggestedOldString !== undefined
          ? { suggestedOldString: result.suggestedOldString }
          : {}),
        ...(result.mismatch ? { mismatch: result.mismatch } : {}),
        ...(options?.offered ? { offered: options.offered } : {})
      });
    }

    const prepared = prepareWriteContent(relativePath, result.content, oldContent);
    if (prepared.content === oldContent) {
      return unchangedEditResult(relativePath, result.strategy);
    }
    const structure = await assessWriteStructure(
      relativePath,
      oldContent,
      prepared.content,
      "replace"
    );
    const bytes = encodeEditable(prepared.content, file.codec);
    await writeFileAtomicAsync(absPath, bytes, { followSymlinks: true });

    // Update tracker so chained edits don't require an extra read.
    await recordWritten(context.tracker, absPath);

    const stats = countLineChanges(oldContent, prepared.content);

    return {
      success: true,
      path: relativePath,
      additions: stats.additions,
      deletions: stats.deletions,
      strategy: result.strategy,
      ...storedDiffersField(prepared.storedDiffers),
      ...(structure.warning ? { warning: structure.warning } : {}),
      ...(structure.issues.length > 0 ? { structure_issues: structure.issues } : {}),
      ...(result.editedRegion ? { edited_region: result.editedRegion.text } : {})
    };
  } finally {
    FileLock.release(absPath);
  }
}

/**
 * Apply several search/replace edits to one file in a single pass.
 *
 * Sequential in memory (later edits see earlier — Claude MultiEdit), then
 * committed once. Any miss leaves the original bytes untouched and reports
 * every in-memory match that preceded the failure.
 */
export async function replaceManyInFile(
  context: ReplaceContext,
  relativePath: string,
  edits: FileEdit[],
  options?: { offered?: OfferedTools }
): Promise<EditFileResult> {
  if (edits.length === 0) {
    throw new Error("workspace_replace failed: edits array is empty");
  }
  assertJsonAppendAllowed(relativePath, "", options?.offered);
  const absPath = context.resolvePath(relativePath);
  await ensureEditable(context.tracker, absPath, relativePath);

  await FileLock.acquire(absPath);
  try {
    const file = await readTextFile(absPath);
    const oldContent = file.text;
    const plan = planReplaceBatch(oldContent, edits);
    if (!plan.ok) {
      const kind = plan.failure.kind === "ambiguous" ? "ambiguous_match" : "match_miss";
      const label =
        plan.failure.kind === "ambiguous"
          ? `ambiguous old_string in ${relativePath}`
          : `old_string not found in ${relativePath}`;
      throw buildReplaceDiagnosticError({
        relativePath,
        label: `workspace_replace failed at edits[${plan.failedIndex}]: ${label}`,
        kind,
        oldString: edits[plan.failedIndex]!.oldText,
        diagnosis: plan.failure.diagnosis,
        preview: plan.failure.preview,
        ...(plan.failure.suggestedOldString !== undefined
          ? { suggestedOldString: plan.failure.suggestedOldString }
          : {}),
        ...(plan.failure.mismatch ? { mismatch: plan.failure.mismatch } : {}),
        ...(options?.offered ? { offered: options.offered } : {}),
        failedIndex: plan.failedIndex,
        editsRequested: edits.length,
        editsApplied: 0,
        matchedIndices: plan.matchedIndices
      });
    }

    const prepared = prepareWriteContent(relativePath, plan.content, oldContent);
    const content = prepared.content;
    if (content === oldContent) {
      return {
        ...unchangedEditResult(relativePath, plan.strategies.join("+")),
        edits_requested: edits.length,
        edits_applied: 0
      };
    }
    const structure = await assessWriteStructure(relativePath, oldContent, content, "replace");
    const bytes = encodeEditable(content, file.codec);
    await writeFileAtomicAsync(absPath, bytes, { followSymlinks: true });

    await recordWritten(context.tracker, absPath);

    const stats = countLineChanges(oldContent, content);
    const editedRegion = plan.tolerant ? describeEditedRegion(oldContent, content) : null;
    return {
      success: true,
      path: relativePath,
      additions: stats.additions,
      deletions: stats.deletions,
      strategy: plan.strategies.join("+"),
      edits_requested: edits.length,
      edits_applied: edits.length,
      ...storedDiffersField(prepared.storedDiffers),
      ...(structure.warning ? { warning: structure.warning } : {}),
      ...(structure.issues.length > 0 ? { structure_issues: structure.issues } : {}),
      ...(editedRegion ? { edited_region: editedRegion.text } : {})
    };
  } finally {
    FileLock.release(absPath);
  }
}

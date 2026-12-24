import { appendFile as appendFileAsync, mkdir, readFile } from "node:fs/promises";
import * as path from "node:path";
import { cascadeReplace, describeEditedRegion } from "../workspace-write/replacers.js";
import { planReplaceBatch } from "../workspace-write/batch.js";
import { applyWorkspacePatch, type AppliedWorkspacePatch } from "../workspace-write/patch.js";
import { ReadStateTracker, FileLock, validateSandbox } from "../workspace-write/guards.js";
import { countLineChanges } from "../workspace-write/diff-preview.js";
import { ensureEditable, recordWritten } from "../workspace-write/edit-preflight.js";
import type { OfferedTools } from "../tool-result/tool-diagnostic-envelope.js";
import { buildReplaceDiagnosticError } from "../workspace-write/replace-diagnostic-error.js";
import {
  replaceManyAcrossFiles,
  type FileEdit,
  type FileEditBatch,
  type ReplaceAcrossFilesResult
} from "../workspace-write/replace-across-files.js";
import {
  assertJsonAppendAllowed,
  assessWriteStructure
} from "../workspace-write/structural-validation.js";
import {
  assertTargetIsWritableFile,
  storedDiffersField,
  normalizeForDuplicateDetection,
  prepareWriteContent
} from "../workspace-write/write-content.js";
import {
  unchangedEditResult,
  type EditFileResult,
  type WriteFileResult
} from "../workspace-write/write-results.js";
import { writeFileAtomicAsync } from "../../utils/atomic-write.js";
import {
  decodedText,
  encodeAppendTail,
  encodeEditable,
  encodeOverwrite,
  readTextFile,
  readAppendTarget
} from "../workspace-write/text-file-codec.js";

export { ReadStateTracker, validateSandbox };
export {
  isPartialReplaceCommit,
  type AppendFileResult,
  type CreateFileResult,
  type EditFileResult,
  type EditFileSuccess,
  type WriteFileResult
} from "../workspace-write/write-results.js";

export interface WorkspaceWriteOptions {
  tracker?: ReadStateTracker;
  extraRoots?: string[];
}

export class WorkspaceWriteTools {
  /** The read record this instance guards writes with (identity is compared by its owner). */
  readonly tracker: ReadStateTracker | undefined;
  private readonly extraRoots: string[];

  constructor(
    private readonly workspaceRoot: string,
    options?: WorkspaceWriteOptions
  ) {
    this.tracker = options?.tracker;
    this.extraRoots = options?.extraRoots ?? [];
  }

  private resolvePath(relativePath: string): string {
    // Every WriteTools path is a mutation target: protected targets refused under any spelling.
    return validateSandbox(this.workspaceRoot, relativePath, this.extraRoots, { access: "write" });
  }

  /** Optional capable-model patch syntax; old_string/new_string remains the default path. */
  async applyPatch(
    patch: string,
    mapPath?: (patchPath: string) => string,
    offered?: OfferedTools
  ): Promise<AppliedWorkspacePatch> {
    return applyWorkspacePatch(patch, {
      workspaceRoot: this.workspaceRoot,
      extraRoots: this.extraRoots,
      ...(this.tracker ? { tracker: this.tracker } : {}),
      ...(mapPath ? { mapPath } : {}),
      ...(offered ? { offered } : {})
    });
  }

  /**
   * Under the file lock: an external edit, or a change since the model last read
   * the file, stops the overwrite. A file the tracker never saw is overwritten —
   * its state is empty after a restart, resume or compaction, and the checkpoint
   * keeps the old bytes.
   */
  private async assertWriteAllowed(absPath: string, relativePath: string): Promise<void> {
    if (this.tracker?.isExternallyModified(absPath)) {
      throw new Error(
        `Safety Guard: File "${relativePath}" was modified outside the agent. Call workspace_read before editing.`
      );
    }
    if (this.tracker?.hasRecord(absPath) && (await this.tracker.isStale(absPath))) {
      throw new Error(
        `Safety Guard: File "${relativePath}" changed since you last read it. Call workspace_read before overwriting.`
      );
    }
  }

  /**
   * Atomic write. An existing file the model read and that has since changed is
   * refused; creating a missing or never-read path needs no prior read.
   */
  async write(
    relativePath: string,
    content: string,
    offered?: OfferedTools
  ): Promise<WriteFileResult> {
    assertJsonAppendAllowed(relativePath, "", offered);
    const absPath = this.resolvePath(relativePath);

    await FileLock.acquire(absPath);
    try {
      await this.assertWriteAllowed(absPath, relativePath);
      await assertTargetIsWritableFile(absPath, relativePath);
      const prepared = prepareWriteContent(relativePath, content);
      content = prepared.content;
      const structure = await assessWriteStructure(relativePath, undefined, content, "write");
      await writeFileAtomicAsync(absPath, content, { followSymlinks: true });

      // Record the new mtime so subsequent replace/edit calls don't require
      // an extra read — the model already knows the content it just wrote.
      await recordWritten(this.tracker, absPath);

      const bytes = Buffer.byteLength(content, "utf8");
      return {
        success: true,
        path: path.relative(this.workspaceRoot, absPath),
        bytes,
        ...storedDiffersField(prepared.storedDiffers),
        ...(structure.warning ? { warning: structure.warning } : {}),
        ...(structure.issues.length > 0 ? { structure_issues: structure.issues } : {})
      };
    } finally {
      FileLock.release(absPath);
    }
  }

  /**
   * Create or overwrite a file. Overwrites existing files (O_TRUNC semantics)
   * and keeps their encoding when the content changes; a new file is UTF-8.
   * Does NOT require a prior read — this is intentional for full-file rewrites.
   */
  async create(
    relativePath: string,
    content: string,
    offered?: OfferedTools
  ): Promise<WriteFileResult> {
    assertJsonAppendAllowed(relativePath, "", offered);
    const absPath = this.resolvePath(relativePath);

    await FileLock.acquire(absPath);
    try {
      await assertTargetIsWritableFile(absPath, relativePath);
      let previous: Buffer | undefined;
      try {
        previous = await readFile(absPath);
      } catch {
        previous = undefined;
      }
      const existing = previous ? decodedText(previous) : undefined;
      const prepared = prepareWriteContent(relativePath, content);
      content = prepared.content;
      const structure = await assessWriteStructure(relativePath, existing, content, "create");
      const stored = encodeOverwrite(content, previous);
      await writeFileAtomicAsync(absPath, stored.bytes, { followSymlinks: true });
      // Record as read so workspace_replace/edit can follow without a manual read.
      await recordWritten(this.tracker, absPath);
      return {
        success: true,
        path: path.relative(this.workspaceRoot, absPath),
        bytes: stored.bytes.length,
        ...(existing !== undefined ? { host_upgrade: "create_overwrite" as const } : {}),
        ...storedDiffersField([...prepared.storedDiffers, ...stored.storedDiffers]),
        ...(structure.warning ? { warning: structure.warning } : {}),
        ...(structure.issues.length > 0 ? { structure_issues: structure.issues } : {})
      };
    } finally {
      FileLock.release(absPath);
    }
  }

  /**
   * Replace text via the tolerant cascade (exact → EOL → punctuation-fold →
   * line-trim → indent-flex → unique-fragment → block-anchor). Whitespace and
   * typographic punctuation only — no semantic fuzzy.
   */
  async replace(
    relativePath: string,
    oldText: string,
    newText: string,
    options?: { replaceAll?: boolean; offered?: OfferedTools }
  ): Promise<EditFileResult> {
    assertJsonAppendAllowed(relativePath, "", options?.offered);
    const absPath = this.resolvePath(relativePath);
    await ensureEditable(this.tracker, absPath, relativePath);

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
      await recordWritten(this.tracker, absPath);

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
  async replaceMany(
    relativePath: string,
    edits: FileEdit[],
    options?: { offered?: OfferedTools }
  ): Promise<EditFileResult> {
    if (edits.length === 0) {
      throw new Error("workspace_replace failed: edits array is empty");
    }
    assertJsonAppendAllowed(relativePath, "", options?.offered);
    const absPath = this.resolvePath(relativePath);
    await ensureEditable(this.tracker, absPath, relativePath);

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

      await recordWritten(this.tracker, absPath);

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

  /** Batched search/replace across files — all files validated in memory, then one transaction. */
  async replaceManyAcrossFiles(
    batches: FileEditBatch[],
    offered?: OfferedTools
  ): Promise<ReplaceAcrossFilesResult> {
    return replaceManyAcrossFiles(
      {
        resolvePath: (relativePath) => this.resolvePath(relativePath),
        tracker: this.tracker,
        ...(offered ? { offered } : {})
      },
      batches
    );
  }

  /**
   * Append content to the end of a file.
   */
  async append(
    relativePath: string,
    content: string,
    offered?: OfferedTools
  ): Promise<WriteFileResult> {
    if (content.trim().length === 0) {
      throw new Error(`Safety Guard: Refusing to append empty content to "${relativePath}".`);
    }
    assertJsonAppendAllowed(relativePath, "", offered);
    const absPath = this.resolvePath(relativePath);

    await FileLock.acquire(absPath);
    try {
      await assertTargetIsWritableFile(absPath, relativePath);

      // appendFile creates the file if absent.
      const current = await readAppendTarget(absPath);
      const existing = current?.text ?? "";

      const normalizedExisting = normalizeForDuplicateDetection(existing);
      const normalizedAppend = normalizeForDuplicateDetection(content);
      if (
        normalizedAppend.length >= 80 &&
        normalizedExisting.length > 0 &&
        normalizedExisting.includes(normalizedAppend)
      ) {
        throw new Error(
          `Safety Guard: workspace_append refused duplicate content for "${relativePath}". ` +
            "This exact block is already present in the file. Do not append it again; " +
            "use workspace_read to inspect the current file, then workspace_replace " +
            "for a targeted fix or workspace_create for an intentional clean full-file repair."
        );
      }

      assertJsonAppendAllowed(relativePath, existing, offered);

      const needsBoundaryNewline =
        existing.length > 0 && !existing.endsWith("\n") && !content.startsWith("\n");
      const contentToAppend = needsBoundaryNewline ? `\n${content}` : content;
      const combined = `${existing}${contentToAppend}`;
      const structure = await assessWriteStructure(relativePath, existing, combined, "append", {
        rawAppend: content
      });

      const tail = encodeAppendTail(contentToAppend, current?.codec);
      const parent = path.dirname(absPath);
      await mkdir(parent, { recursive: true });
      await appendFileAsync(absPath, tail);
      await recordWritten(this.tracker, absPath);

      return {
        success: true,
        path: path.relative(this.workspaceRoot, absPath),
        bytes: tail.length,
        ...(needsBoundaryNewline ? { boundary_newline_inserted: true } : {}),
        ...(structure.warning ? { warning: structure.warning } : {}),
        ...(structure.issues.length > 0 ? { structure_issues: structure.issues } : {})
      };
    } finally {
      FileLock.release(absPath);
    }
  }
}
